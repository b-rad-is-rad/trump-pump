# 🚀 Trump Pump 📈

![Trump Pump](images/trump.png)

Monitors tweets from Trump family accounts in real-time, analyzes them for positive stock sentiment using AI, and sends SMS alerts with the stock ticker and a 1-3 rating. 💰

## 🧠 How It Works

Every 60 seconds, a Lambda function:

1. 🔍 Scrapes the latest tweets from Trump family accounts (@realDonaldTrump, @DonaldJTrumpJr, @EricTrump, @IvankaTrump, @TiffanyATrump)
2. 🆕 Compares against last seen tweet IDs to find new tweets
3. 🤖 Sends each new tweet to Claude AI for stock sentiment analysis
4. 📱 If positive stock sentiment is detected, sends you an SMS with the ticker, tweet, and rating

### 🎯 Rating Scale

- **1** 👍 — Mentions a company/stock in a positive light
- **2** 🔥 — Strong positive sentiment toward a company
- **3** 🚨 — Explicit buy signal or direct endorsement (e.g., "Everyone should go buy a Dell!")

## ⚙️ Prerequisites

### 1. Install Terraform

```bash
brew tap hashicorp/tap
brew install hashicorp/tap/terraform
```

Verify it's installed:

```bash
terraform --version
```

### 2. Install AWS CLI

```bash
brew install awscli
```

Verify it's installed:

```bash
aws --version
```

### 3. 🔑 Configure AWS Credentials

You need an AWS account. If you don't have one, sign up at https://aws.amazon.com.

Create an IAM user (or use SSO) with admin permissions, then configure the CLI:

```bash
aws configure
```

It will prompt you for:
- **AWS Access Key ID** — from your IAM user
- **AWS Secret Access Key** — from your IAM user
- **Default region** — use `us-east-1` (or whichever you prefer)
- **Output format** — `json`

### 4. 🐦 Create a Free X (Twitter) Account

Sign up at https://x.com. You just need a basic free account — no paid API tier required.

### 5. 🤖 Get an Anthropic API Key

Sign up at https://console.anthropic.com, add billing, and create an API key.

## 🛠️ Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. 🔒 Store Secrets in AWS SSM

Run these commands once, replacing the placeholder values with your actual credentials:

```bash
aws ssm put-parameter \
  --name "/trump-pump/twitter-username" \
  --value "YOUR_TWITTER_USERNAME" \
  --type SecureString

aws ssm put-parameter \
  --name "/trump-pump/twitter-password" \
  --value "YOUR_TWITTER_PASSWORD" \
  --type SecureString

aws ssm put-parameter \
  --name "/trump-pump/twitter-email" \
  --value "YOUR_TWITTER_EMAIL" \
  --type SecureString

aws ssm put-parameter \
  --name "/trump-pump/anthropic-api-key" \
  --value "sk-ant-YOUR_KEY_HERE" \
  --type SecureString
```

To verify they were stored correctly:

```bash
aws ssm get-parameter --name "/trump-pump/twitter-username" --with-decryption --query "Parameter.Value" --output text
```

### 3. 📝 Create Terraform Variables

```bash
cp terraform/terraform.tfvars.example terraform/terraform.tfvars
```

Edit `terraform/terraform.tfvars` with your phone number (E.164 format):

```hcl
aws_region   = "us-east-1"
phone_number = "+15551234567"
```

### 4. 🚀 Build and Deploy

Build the Lambda package:

```bash
npm run package
```

Deploy with Terraform:

```bash
cd terraform
terraform init
terraform apply
```

Review the plan and type `yes` to confirm.

## 🧪 Testing

### 🖥️ Local Test (before deploying)

You can run the full flow on your machine before deploying to AWS. This uses your local AWS credentials to read SSM secrets and send SMS, so make sure you've completed the SSM setup first.

```bash
npm run test:local
```

This will scrape tweets, analyze them with Claude, and send SMS alerts just like the Lambda would. Logs print to your terminal so you can see exactly what's happening.

### 🧪 Test Mode

Most tweets won't be about stocks, so you may not receive an SMS during a normal test. Test mode forces an SMS for the first tweet it finds (regardless of sentiment) so you can verify the full pipeline end-to-end.

**Locally:**

```bash
TEST_MODE=true npm run test:local
```

**Deployed Lambda:**

First, grab your SNS topic ARN:

```bash
SNS_ARN=$(aws sns list-topics --query 'Topics[?contains(TopicArn, `trump-pump`)].TopicArn' --output text)
```

Then toggle test mode on, invoke, and toggle it off:

```bash
aws lambda update-function-configuration \
  --function-name trump-pump-scanner \
  --environment "Variables={SNS_TOPIC_ARN=$SNS_ARN,TEST_MODE=true}"

aws lambda invoke \
  --function-name trump-pump-scanner \
  --log-type Tail \
  --query 'LogResult' \
  --output text /dev/null | base64 --decode

aws lambda update-function-configuration \
  --function-name trump-pump-scanner \
  --environment "Variables={SNS_TOPIC_ARN=$SNS_ARN}"
```

You'll receive a text with ticker `$TEST` confirming scraping, Claude analysis, and SMS delivery all work. ✅

### ☁️ Remote Test (after deploying)

Invoke the Lambda manually (normal mode, only sends SMS for actual stock sentiment):

```bash
aws lambda invoke \
  --function-name trump-pump-scanner \
  --log-type Tail \
  --query 'LogResult' \
  --output text /dev/null | base64 --decode
```

### 👀 Watch Live Logs

Stream CloudWatch logs in real-time to watch scheduled invocations:

```bash
aws logs tail /aws/lambda/trump-pump-scanner --follow
```

## 🔄 Updating

After making code changes:

```bash
npm run package
cd terraform
terraform apply
```

## 💣 Tearing Down

To remove all resources:

```bash
cd terraform
terraform destroy
```

Then optionally clean up SSM secrets:

```bash
aws ssm delete-parameter --name "/trump-pump/twitter-username"
aws ssm delete-parameter --name "/trump-pump/twitter-password"
aws ssm delete-parameter --name "/trump-pump/twitter-email"
aws ssm delete-parameter --name "/trump-pump/anthropic-api-key"
```

## 💸 Cost

This runs at near-zero cost:
- **Lambda** — free tier covers this easily (~43,200 invocations/month at 1/min)
- **SSM Parameter Store** — free
- **Claude Haiku** — fractions of a cent per tweet analyzed
- **SNS SMS** — ~$0.0075 per text message sent
- **CloudWatch Logs** — negligible

Estimated monthly cost: **$0-2** depending on how many stock-related tweets are detected. 🤑
