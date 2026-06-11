terraform {
  required_version = ">= 1.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

variable "aws_region" {
  description = "AWS region to deploy to"
  type        = string
  default     = "us-east-1"
}

variable "schedule_rate" {
  description = "How often to check for new tweets"
  type        = string
  default     = "rate(1 minute)"
}

# --- IAM ---

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

# Scanner Lambda Role (existing)

resource "aws_iam_role" "lambda" {
  name               = "trump-pump-lambda-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "lambda_permissions" {
  # CloudWatch Logs
  statement {
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:*:*:*"]
  }

  # SSM - read secrets
  statement {
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/*"]
  }

  # SSM - write last seen post ID
  statement {
    actions   = ["ssm:PutParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/*"]
  }

  # KMS decrypt for SecureString params
  statement {
    actions   = ["kms:Decrypt"]
    resources = ["*"]
  }

  # DynamoDB - read/write events
  statement {
    actions   = ["dynamodb:GetItem", "dynamodb:PutItem"]
    resources = [aws_dynamodb_table.events.arn]
  }
}

resource "aws_iam_role_policy" "lambda" {
  name   = "trump-pump-lambda-policy"
  role   = aws_iam_role.lambda.id
  policy = data.aws_iam_policy_document.lambda_permissions.json
}

# Filing Processor Lambda Role

resource "aws_iam_role" "filing_processor" {
  name               = "trump-pump-filing-processor-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "filing_processor_permissions" {
  # CloudWatch Logs
  statement {
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:*:*:*"]
  }

  # SSM - read secrets (Anthropic API key)
  statement {
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/*"]
  }

  # KMS decrypt for SecureString params
  statement {
    actions   = ["kms:Decrypt"]
    resources = ["*"]
  }

  # S3 - read filing PDFs
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.filings.arn}/*"]
  }

  # S3 - list bucket for bulk processing
  statement {
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.filings.arn]
  }

  # DynamoDB - write events
  statement {
    actions   = ["dynamodb:GetItem", "dynamodb:PutItem"]
    resources = [aws_dynamodb_table.events.arn]
  }
}

resource "aws_iam_role_policy" "filing_processor" {
  name   = "trump-pump-filing-processor-policy"
  role   = aws_iam_role.filing_processor.id
  policy = data.aws_iam_policy_document.filing_processor_permissions.json
}

# --- S3 Bucket for Filing PDFs ---

resource "aws_s3_bucket" "filings" {
  bucket = "trump-pump-filings-615292856538"
}

resource "aws_s3_bucket_public_access_block" "filings" {
  bucket = aws_s3_bucket.filings.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# --- DynamoDB Table ---

resource "aws_dynamodb_table" "stock_filings" {
  name         = "trump-stock-filings"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "ticker"
  range_key    = "sort_key"

  attribute {
    name = "ticker"
    type = "S"
  }

  attribute {
    name = "sort_key"
    type = "S"
  }
}

# --- Scanner Lambda (existing) ---

resource "aws_lambda_function" "scanner" {
  function_name = "trump-pump-scanner"
  role          = aws_iam_role.lambda.arn
  handler       = "handler.handler"
  runtime       = "nodejs22.x"
  timeout       = 120
  memory_size   = 256

  filename         = "${path.module}/scanner.zip"
  source_code_hash = filebase64sha256("${path.module}/scanner.zip")

  environment {
    variables = {
      EVENTS_TABLE = aws_dynamodb_table.events.name
      NODE_OPTIONS = "--no-deprecation"
    }
  }
}

resource "aws_cloudwatch_log_group" "lambda" {
  name              = "/aws/lambda/${aws_lambda_function.scanner.function_name}"
  retention_in_days = 7
}

# --- Filing Processor Lambda (new) ---

resource "aws_lambda_function" "filing_processor" {
  function_name = "trump-pump-filing-processor"
  role          = aws_iam_role.filing_processor.arn
  handler       = "handler.handler"
  runtime       = "nodejs22.x"
  timeout       = 900
  memory_size   = 1024

  filename         = "${path.module}/filing-processor.zip"
  source_code_hash = filebase64sha256("${path.module}/filing-processor.zip")

  environment {
    variables = {
      EVENTS_TABLE  = aws_dynamodb_table.events.name
      NODE_OPTIONS  = "--no-deprecation"
    }
  }
}

resource "aws_cloudwatch_log_group" "filing_processor" {
  name              = "/aws/lambda/${aws_lambda_function.filing_processor.function_name}"
  retention_in_days = 7
}

# --- EventBridge (Scanner Schedule) ---

resource "aws_cloudwatch_event_rule" "schedule" {
  name                = "trump-pump-schedule"
  description         = "Trigger tweet scanner on schedule"
  schedule_expression = var.schedule_rate
}

resource "aws_cloudwatch_event_target" "lambda" {
  rule      = aws_cloudwatch_event_rule.schedule.name
  target_id = "trump-pump-scanner"
  arn       = aws_lambda_function.scanner.arn
}

resource "aws_lambda_permission" "eventbridge" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.scanner.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.schedule.arn
}

# --- News Scanner Lambda ---

resource "aws_iam_role" "news_scanner" {
  name               = "trump-pump-news-scanner-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "news_scanner_permissions" {
  # CloudWatch Logs
  statement {
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:*:*:*"]
  }

  # SSM - read secrets + last-seen IDs
  statement {
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/*"]
  }

  # SSM - write last-seen IDs
  statement {
    actions   = ["ssm:PutParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/news-scanner/*"]
  }

  # KMS decrypt for SecureString params
  statement {
    actions   = ["kms:Decrypt"]
    resources = ["*"]
  }

  # DynamoDB - read/write events
  statement {
    actions   = ["dynamodb:GetItem", "dynamodb:PutItem"]
    resources = [aws_dynamodb_table.events.arn]
  }
}

resource "aws_iam_role_policy" "news_scanner" {
  name   = "trump-pump-news-scanner-policy"
  role   = aws_iam_role.news_scanner.id
  policy = data.aws_iam_policy_document.news_scanner_permissions.json
}

resource "aws_lambda_function" "news_scanner" {
  function_name = "trump-pump-news-scanner"
  role          = aws_iam_role.news_scanner.arn
  handler       = "handler.handler"
  runtime       = "nodejs22.x"
  timeout       = 60
  memory_size   = 256

  filename         = "${path.module}/news-scanner.zip"
  source_code_hash = filebase64sha256("${path.module}/news-scanner.zip")

  environment {
    variables = {
      TABLE_NAME   = aws_dynamodb_table.events.name
      NODE_OPTIONS = "--no-deprecation"
    }
  }
}

resource "aws_cloudwatch_log_group" "news_scanner" {
  name              = "/aws/lambda/${aws_lambda_function.news_scanner.function_name}"
  retention_in_days = 7
}

# --- Events DynamoDB Table ---

resource "aws_dynamodb_table" "events" {
  name         = "trump-pump-events"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "ticker"
  range_key    = "sort_key"

  attribute {
    name = "ticker"
    type = "S"
  }

  attribute {
    name = "sort_key"
    type = "S"
  }
}

# --- EventBridge (News Scanner Schedule) ---

resource "aws_cloudwatch_event_rule" "news_scanner_schedule" {
  name                = "trump-pump-news-scanner-schedule"
  description         = "Trigger news scanner every 5 minutes"
  schedule_expression = "rate(5 minutes)"
}

resource "aws_cloudwatch_event_target" "news_scanner" {
  rule      = aws_cloudwatch_event_rule.news_scanner_schedule.name
  target_id = "trump-pump-news-scanner"
  arn       = aws_lambda_function.news_scanner.arn
}

resource "aws_lambda_permission" "news_scanner_eventbridge" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.news_scanner.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.news_scanner_schedule.arn
}

# --- Outputs ---

output "lambda_function_name" {
  value = aws_lambda_function.scanner.function_name
}

output "filing_processor_function_name" {
  value = aws_lambda_function.filing_processor.function_name
}

output "filings_bucket_name" {
  value = aws_s3_bucket.filings.id
}

output "dynamodb_table_name" {
  value = aws_dynamodb_table.stock_filings.name
}

output "news_scanner_function_name" {
  value = aws_lambda_function.news_scanner.function_name
}

output "events_table_name" {
  value = aws_dynamodb_table.events.name
}
