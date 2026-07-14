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

variable "signal_emitter_test_mode" {
  description = "When true, signal-emitter sends Pushover to owner only"
  type        = string
  default     = "false"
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
    resources = ["arn:aws:kms:${var.aws_region}:615292856538:key/38d7c857-bb46-43cd-a15d-23710ab61176"]
  }

  # DynamoDB - read/write events
  statement {
    actions   = ["dynamodb:GetItem", "dynamodb:PutItem"]
    resources = [aws_dynamodb_table.events.arn]
  }

  # SQS - send signal gen messages
  statement {
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.signal_gen.arn]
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
    resources = ["arn:aws:kms:${var.aws_region}:615292856538:key/38d7c857-bb46-43cd-a15d-23710ab61176"]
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

  # SQS - send signal gen messages
  statement {
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.signal_gen.arn]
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
      EVENTS_TABLE     = aws_dynamodb_table.events.name
      SIGNAL_QUEUE_URL = aws_sqs_queue.signal_gen.url
      NODE_OPTIONS     = "--no-deprecation"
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
      EVENTS_TABLE     = aws_dynamodb_table.events.name
      SIGNAL_QUEUE_URL = aws_sqs_queue.signal_gen.url
      NODE_OPTIONS     = "--no-deprecation"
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
    resources = ["arn:aws:kms:${var.aws_region}:615292856538:key/38d7c857-bb46-43cd-a15d-23710ab61176"]
  }

  # DynamoDB - read/write events + scan for the daily decay sweep
  statement {
    actions   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Scan"]
    resources = [aws_dynamodb_table.events.arn]
  }

  # SQS - send signal gen messages
  statement {
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.signal_gen.arn]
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
  timeout       = 180
  memory_size   = 256

  filename         = "${path.module}/news-scanner.zip"
  source_code_hash = filebase64sha256("${path.module}/news-scanner.zip")

  environment {
    variables = {
      TABLE_NAME       = aws_dynamodb_table.events.name
      SIGNAL_QUEUE_URL = aws_sqs_queue.signal_gen.url
      NODE_OPTIONS     = "--no-deprecation"
    }
  }
}

resource "aws_cloudwatch_log_group" "news_scanner" {
  name              = "/aws/lambda/${aws_lambda_function.news_scanner.function_name}"
  retention_in_days = 7
}

# Don't auto-retry failed async invocations. A timeout used to fire 2 extra
# retries, each re-running the full (expensive) scan — so a single slow run cost
# 3x. The scheduled 5-minute cadence already provides the retry.
resource "aws_lambda_function_event_invoke_config" "news_scanner" {
  function_name          = aws_lambda_function.news_scanner.function_name
  maximum_retry_attempts = 0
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

  attribute {
    name = "event_date"
    type = "S"
  }

  global_secondary_index {
    name            = "ticker-event-date-index"
    hash_key        = "ticker"
    range_key       = "event_date"
    projection_type = "ALL"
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

# --- Disclosure Scraper Lambda ---

resource "aws_iam_role" "disclosure_scraper" {
  name               = "trump-pump-disclosure-scraper-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "disclosure_scraper_permissions" {
  # CloudWatch Logs
  statement {
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:*:*:*"]
  }

  # SSM - read last-seen date
  statement {
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/*"]
  }

  # SSM - write last-seen date
  statement {
    actions   = ["ssm:PutParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/disclosure-scraper/*"]
  }

  # S3 - upload filing PDFs
  statement {
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.filings.arn}/*"]
  }

  # Lambda - invoke filing processor
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.filing_processor.arn]
  }
}

resource "aws_iam_role_policy" "disclosure_scraper" {
  name   = "trump-pump-disclosure-scraper-policy"
  role   = aws_iam_role.disclosure_scraper.id
  policy = data.aws_iam_policy_document.disclosure_scraper_permissions.json
}

resource "aws_lambda_function" "disclosure_scraper" {
  function_name = "trump-pump-disclosure-scraper"
  role          = aws_iam_role.disclosure_scraper.arn
  handler       = "handler.handler"
  runtime       = "nodejs22.x"
  timeout       = 120
  memory_size   = 256

  filename         = "${path.module}/disclosure-scraper.zip"
  source_code_hash = filebase64sha256("${path.module}/disclosure-scraper.zip")

  environment {
    variables = {
      FILINGS_BUCKET            = aws_s3_bucket.filings.id
      FILING_PROCESSOR_FUNCTION = aws_lambda_function.filing_processor.function_name
      NODE_OPTIONS              = "--no-deprecation"
    }
  }
}

resource "aws_cloudwatch_log_group" "disclosure_scraper" {
  name              = "/aws/lambda/${aws_lambda_function.disclosure_scraper.function_name}"
  retention_in_days = 7
}

# EventBridge - daily at 6AM Eastern (10:00 UTC / 11:00 UTC depending on DST)
resource "aws_cloudwatch_event_rule" "disclosure_scraper_schedule" {
  name                = "trump-pump-disclosure-scraper-schedule"
  description         = "Check OGE for new Trump 278-T filings daily at 6AM ET"
  schedule_expression = "cron(0 10 * * ? *)"
}

resource "aws_cloudwatch_event_target" "disclosure_scraper" {
  rule      = aws_cloudwatch_event_rule.disclosure_scraper_schedule.name
  target_id = "trump-pump-disclosure-scraper"
  arn       = aws_lambda_function.disclosure_scraper.arn
}

resource "aws_lambda_permission" "disclosure_scraper_eventbridge" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.disclosure_scraper.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.disclosure_scraper_schedule.arn
}

# --- SQS Queue for Signal Generation ---

resource "aws_sqs_queue" "signal_gen_dlq" {
  name                      = "trump-pump-signal-gen-dlq"
  message_retention_seconds = 1209600 # 14 days
}

resource "aws_sqs_queue" "signal_gen" {
  name                       = "trump-pump-signal-gen"
  visibility_timeout_seconds = 120
  message_retention_seconds  = 86400 # 1 day

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.signal_gen_dlq.arn
    maxReceiveCount     = 3
  })
}

# --- Signal Emitter Lambda ---

resource "aws_iam_role" "signal_emitter" {
  name               = "trump-pump-signal-emitter-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "signal_emitter_permissions" {
  # CloudWatch Logs
  statement {
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:*:*:*"]
  }

  # SSM - read secrets (Pushover keys, Clerk key, etc.)
  statement {
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/*"]
  }

  # KMS decrypt for SecureString params
  statement {
    actions   = ["kms:Decrypt"]
    resources = ["arn:aws:kms:${var.aws_region}:615292856538:key/38d7c857-bb46-43cd-a15d-23710ab61176"]
  }

  # DynamoDB - query events via GSI
  statement {
    actions = ["dynamodb:GetItem", "dynamodb:Query"]
    resources = [
      aws_dynamodb_table.events.arn,
      "${aws_dynamodb_table.events.arn}/index/*",
    ]
  }

  # SQS - receive/delete messages
  statement {
    actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
    resources = [aws_sqs_queue.signal_gen.arn]
  }

  # SQS - forward L2+ news signals to the trade-automation queue (phase 2)
  statement {
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.trade_gen.arn]
  }

}

resource "aws_iam_role_policy" "signal_emitter" {
  name   = "trump-pump-signal-emitter-policy"
  role   = aws_iam_role.signal_emitter.id
  policy = data.aws_iam_policy_document.signal_emitter_permissions.json
}

resource "aws_lambda_function" "signal_emitter" {
  function_name = "trump-pump-signal-emitter"
  role          = aws_iam_role.signal_emitter.arn
  handler       = "handler.handler"
  runtime       = "nodejs22.x"
  timeout       = 60
  memory_size   = 256

  filename         = "${path.module}/signal-emitter.zip"
  source_code_hash = filebase64sha256("${path.module}/signal-emitter.zip")

  environment {
    variables = {
      EVENTS_TABLE      = aws_dynamodb_table.events.name
      EVENTS_DATE_INDEX = "ticker-event-date-index"
      TEST_MODE         = var.signal_emitter_test_mode
      TRADE_QUEUE_URL   = aws_sqs_queue.trade_gen.url
      NODE_OPTIONS      = "--no-deprecation"
    }
  }
}

resource "aws_cloudwatch_log_group" "signal_emitter" {
  name              = "/aws/lambda/${aws_lambda_function.signal_emitter.function_name}"
  retention_in_days = 7
}

# SQS -> Lambda trigger
resource "aws_lambda_event_source_mapping" "signal_emitter_sqs" {
  event_source_arn = aws_sqs_queue.signal_gen.arn
  function_name    = aws_lambda_function.signal_emitter.arn
  batch_size       = 10
  enabled          = true
}

# --- SES (Email Notifications) ---

resource "aws_ses_domain_identity" "main" {
  domain = "trump-pump.lol"
}

resource "aws_ses_domain_dkim" "main" {
  domain = aws_ses_domain_identity.main.domain
}

# --- Outcome Tracker Lambda ---

resource "aws_iam_role" "outcome_tracker" {
  name               = "trump-pump-outcome-tracker-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

data "aws_iam_policy_document" "outcome_tracker_permissions" {
  # CloudWatch Logs
  statement {
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:*:*:*"]
  }

  # SSM - read Neon database URL
  statement {
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/*"]
  }

  # KMS decrypt for SecureString params
  statement {
    actions   = ["kms:Decrypt"]
    resources = ["arn:aws:kms:${var.aws_region}:615292856538:key/38d7c857-bb46-43cd-a15d-23710ab61176"]
  }
}

resource "aws_iam_role_policy" "outcome_tracker" {
  name   = "trump-pump-outcome-tracker-policy"
  role   = aws_iam_role.outcome_tracker.id
  policy = data.aws_iam_policy_document.outcome_tracker_permissions.json
}

resource "aws_lambda_function" "outcome_tracker" {
  function_name = "trump-pump-outcome-tracker"
  role          = aws_iam_role.outcome_tracker.arn
  handler       = "handler.handler"
  runtime       = "nodejs22.x"
  timeout       = 300
  memory_size   = 256

  filename         = "${path.module}/outcome-tracker.zip"
  source_code_hash = filebase64sha256("${path.module}/outcome-tracker.zip")

  environment {
    variables = {
      NODE_OPTIONS = "--no-deprecation"
    }
  }
}

resource "aws_cloudwatch_log_group" "outcome_tracker" {
  name              = "/aws/lambda/${aws_lambda_function.outcome_tracker.function_name}"
  retention_in_days = 7
}

# Daily, after US market close (23:00 UTC = 6-7pm ET year-round)
resource "aws_cloudwatch_event_rule" "outcome_tracker_schedule" {
  name                = "trump-pump-outcome-tracker-schedule"
  description         = "Fill outcome ledger windows nightly after market close"
  schedule_expression = "cron(0 23 * * ? *)"
}

resource "aws_cloudwatch_event_target" "outcome_tracker" {
  rule      = aws_cloudwatch_event_rule.outcome_tracker_schedule.name
  target_id = "trump-pump-outcome-tracker"
  arn       = aws_lambda_function.outcome_tracker.arn
}

resource "aws_lambda_permission" "outcome_tracker_eventbridge" {
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.outcome_tracker.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.outcome_tracker_schedule.arn
}

# --- Phase 2: Live Portfolio Automation ---
# daily-sweep (nightly band sweep -> owner ticket) and trade-emitter (intraday
# event entries). Both are Python, run the strategy engine, write the audit
# trail + read the ledger from Neon. Feature-flagged so the whole stack can be
# applied without wiring it live until you're ready.

variable "enable_portfolio_automation" {
  description = "Deploy the phase-2 daily-sweep + trade-emitter lambdas and their triggers"
  type        = bool
  default     = true
}

# Queue the signal-emitter feeds with L2+ news new/upgrades; trade-emitter drains it.
resource "aws_sqs_queue" "trade_gen_dlq" {
  name = "trump-pump-trade-gen-dlq"
}

resource "aws_sqs_queue" "trade_gen" {
  name                       = "trump-pump-trade-gen"
  visibility_timeout_seconds = 120
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.trade_gen_dlq.arn
    maxReceiveCount     = 3
  })
}

# Shared IAM for both python lambdas: logs, SSM+KMS (Neon URL, Pushover keys),
# DynamoDB read (events scan). trade-emitter additionally drains trade_gen.
data "aws_iam_policy_document" "portfolio_permissions" {
  statement {
    actions   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:*:*:*"]
  }
  statement {
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:*:parameter/trump-pump/*"]
  }
  statement {
    actions   = ["kms:Decrypt"]
    resources = ["arn:aws:kms:${var.aws_region}:615292856538:key/38d7c857-bb46-43cd-a15d-23710ab61176"]
  }
  statement {
    actions   = ["dynamodb:Scan"]
    resources = [aws_dynamodb_table.events.arn]
  }
}

resource "aws_iam_role" "portfolio" {
  count              = var.enable_portfolio_automation ? 1 : 0
  name               = "trump-pump-portfolio-role"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
}

resource "aws_iam_role_policy" "portfolio" {
  count  = var.enable_portfolio_automation ? 1 : 0
  name   = "trump-pump-portfolio-policy"
  role   = aws_iam_role.portfolio[0].id
  policy = data.aws_iam_policy_document.portfolio_permissions.json
}

# trade-emitter needs to drain the trade_gen queue
resource "aws_iam_role_policy" "portfolio_sqs" {
  count = var.enable_portfolio_automation ? 1 : 0
  name  = "trump-pump-portfolio-sqs-policy"
  role  = aws_iam_role.portfolio[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
      Resource = aws_sqs_queue.trade_gen.arn
    }]
  })
}

# daily-sweep: nightly band sweep + owner ticket + audit trail
resource "aws_lambda_function" "daily_sweep" {
  count         = var.enable_portfolio_automation ? 1 : 0
  function_name = "trump-pump-daily-sweep"
  role          = aws_iam_role.portfolio[0].arn
  handler       = "daily_sweep.handler"
  runtime       = "python3.12"
  timeout       = 120
  memory_size   = 256

  filename         = "${path.module}/daily-sweep.zip"
  source_code_hash = filebase64sha256("${path.module}/daily-sweep.zip")

  environment {
    variables = {
      EVENTS_TABLE = aws_dynamodb_table.events.name
    }
  }
}

resource "aws_cloudwatch_log_group" "daily_sweep" {
  count             = var.enable_portfolio_automation ? 1 : 0
  name              = "/aws/lambda/trump-pump-daily-sweep"
  retention_in_days = 14
}

# Weekdays 13:25 UTC = 7:25am Mountain (MDT), just before the 9:30 ET / 7:30 MDT open.
resource "aws_cloudwatch_event_rule" "daily_sweep_schedule" {
  count               = var.enable_portfolio_automation ? 1 : 0
  name                = "trump-pump-daily-sweep-schedule"
  description         = "Pre-open portfolio band sweep + order ticket"
  schedule_expression = "cron(25 13 ? * MON-FRI *)"
}

resource "aws_cloudwatch_event_target" "daily_sweep" {
  count     = var.enable_portfolio_automation ? 1 : 0
  rule      = aws_cloudwatch_event_rule.daily_sweep_schedule[0].name
  target_id = "trump-pump-daily-sweep"
  arn       = aws_lambda_function.daily_sweep[0].arn
}

resource "aws_lambda_permission" "daily_sweep_eventbridge" {
  count         = var.enable_portfolio_automation ? 1 : 0
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.daily_sweep[0].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.daily_sweep_schedule[0].arn
}

# trade-emitter: intraday event entries, triggered by the trade_gen queue
resource "aws_lambda_function" "trade_emitter" {
  count         = var.enable_portfolio_automation ? 1 : 0
  function_name = "trump-pump-trade-emitter"
  role          = aws_iam_role.portfolio[0].arn
  handler       = "trade_emitter.handler"
  runtime       = "python3.12"
  timeout       = 120
  memory_size   = 256

  filename         = "${path.module}/trade-emitter.zip"
  source_code_hash = filebase64sha256("${path.module}/trade-emitter.zip")

  environment {
    variables = {
      EVENTS_TABLE = aws_dynamodb_table.events.name
    }
  }
}

resource "aws_cloudwatch_log_group" "trade_emitter" {
  count             = var.enable_portfolio_automation ? 1 : 0
  name              = "/aws/lambda/trump-pump-trade-emitter"
  retention_in_days = 14
}

resource "aws_lambda_event_source_mapping" "trade_emitter_sqs" {
  count            = var.enable_portfolio_automation ? 1 : 0
  event_source_arn = aws_sqs_queue.trade_gen.arn
  function_name    = aws_lambda_function.trade_emitter[0].arn
  batch_size       = 5
  enabled          = true
}

# --- Outputs ---

output "lambda_function_name" {
  value = aws_lambda_function.scanner.function_name
}

output "trade_gen_queue_url" {
  value = aws_sqs_queue.trade_gen.url
}

output "filing_processor_function_name" {
  value = aws_lambda_function.filing_processor.function_name
}

output "filings_bucket_name" {
  value = aws_s3_bucket.filings.id
}

output "news_scanner_function_name" {
  value = aws_lambda_function.news_scanner.function_name
}

output "events_table_name" {
  value = aws_dynamodb_table.events.name
}

output "signal_queue_url" {
  value = aws_sqs_queue.signal_gen.url
}

output "signal_emitter_function_name" {
  value = aws_lambda_function.signal_emitter.function_name
}

output "disclosure_scraper_function_name" {
  value = aws_lambda_function.disclosure_scraper.function_name
}

output "outcome_tracker_function_name" {
  value = aws_lambda_function.outcome_tracker.function_name
}

output "ses_verification_token" {
  value       = aws_ses_domain_identity.main.verification_token
  description = "Add TXT record: _amazonses.trump-pump.lol -> this value"
}

output "ses_dkim_tokens" {
  value       = aws_ses_domain_dkim.main.dkim_tokens
  description = "Add CNAME records: <token>._domainkey.trump-pump.lol -> <token>.dkim.amazonses.com"
}
