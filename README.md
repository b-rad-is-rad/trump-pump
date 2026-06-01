# 🚀 Trump Pump 📈

![Trump Pump](images/trump.png)

Monitors Trump's Truth Social posts in real-time, analyzes them for positive stock sentiment using AI, and sends email alerts with the stock ticker and a 1-3 rating. 💰

## 🧠 How It Works

Every 60 seconds, a Lambda function:

1. 🔍 Fetches Trump's latest posts from a public Truth Social RSS feed
2. 🆕 Compares against the last seen post ID to find new posts
3. 🤖 Sends each new post to Claude AI for stock sentiment analysis
4. 📧 If positive stock sentiment is detected, sends you an email with the ticker, post, and rating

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

### 4. 🤖 Get an Anthropic API Key

Sign up at https://console.anthropic.com, add billing, and create an API key.

## 🛠️ Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. 🔒 Store Secrets in AWS SSM

```bash
aws ssm put-parameter \
  --name "/trump-pump/anthropic-api-key" \
  --value "sk-ant-YOUR_KEY_HERE" \
  --type SecureString
```

To verify it was stored correctly:

```bash
aws ssm get-parameter --name "/trump-pump/anthropic-api-key" --with-decryption --query "Parameter.Value" --output text
```

### 3. 📝 Create Terraform Variables

```bash
cp terraform/terraform.tfvars.example terraform/terraform.tfvars
```

Edit `terraform/terraform.tfvars` with your email:

```hcl
aws_region = "us-east-1"
email      = "you@example.com"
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

> **Important:** You'll receive a confirmation email from AWS after deploying. You must click the confirm link or you won't receive alerts.

## 🧪 Testing

### 🖥️ Local Test (before deploying)

You can run the full flow on your machine before deploying to AWS. This uses your local AWS credentials to read SSM secrets and send email, so make sure you've completed the SSM setup first.

```bash
npm run test:local
```

This will fetch Truth Social posts, analyze them with Claude, and send email alerts just like the Lambda would. Logs print to your terminal so you can see exactly what's happening.

### 🧪 Test Mode

Most posts won't be about stocks, so you may not receive an email during a normal test. Test mode forces an alert for the first post it finds (regardless of sentiment) so you can verify the full pipeline end-to-end.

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

cd terraform && terraform apply
```

You'll receive an email with ticker `$TEST` confirming the full pipeline works. ✅

The final `terraform apply` resets the Lambda env vars back to normal (removes TEST_MODE).

### 🧪 Test Stock Analysis

Test Claude's analysis against a known stock-related Trump quote (the infamous Dell post):

```bash
npm run test:dell
```

This runs the "Go out and buy a Dell. They're great." quote through the same prompt and shows you the parsed result — no email sent.

### ☁️ Remote Test (after deploying)

Invoke the Lambda manually (normal mode, only sends email for actual stock sentiment):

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
aws ssm delete-parameter --name "/trump-pump/anthropic-api-key"
```

## 💸 Cost

This runs at near-zero cost:
- **Lambda** — free tier covers this easily (~43,200 invocations/month at 1/min)
- **SSM Parameter Store** — free
- **Claude Haiku** — fractions of a cent per post analyzed (~$0.30/day at 19 posts/day)
- **SNS Email** — free
- **CloudWatch Logs** — negligible
- **Truth Social RSS feed** — free, no API key needed

Estimated monthly cost: **$0-1** depending on Trump's posting frequency. 🤑
