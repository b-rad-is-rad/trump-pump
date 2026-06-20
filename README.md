# 🚀💰 Trump Pump 💰🚀

![Trump Pump](images/trump_big_brain.png)

A multi-signal trading intelligence system that monitors Trump's financial activity and public statements to detect stock-moving events. 📈🔥

## 🏗️ Architecture

This is a monorepo containing multiple Lambda functions deployed via Terraform to AWS. 🏛️☁️

### 🤖 Lambdas

| Lambda | Description | Trigger |
|--------|-------------|---------|
| 📡 [**Scanner**](lambdas/scanner/) | Monitors Truth Social posts for stock sentiment in real-time | ⏰ EventBridge (every 60s) |
| 📰 [**News Scanner**](lambdas/news-scanner/) | Monitors political/business RSS feeds for Trump stock endorsements | ⏰ EventBridge (every 5 min) |
| 📄 [**Filing Processor**](lambdas/filing-processor/) | Extracts $100K+ trades from OGE 278-T financial disclosure PDFs | 🔧 Manual invocation |
| 📊 [**Signal Emitter**](lambdas/signal-emitter/) | Evaluates events per ticker, computes signal levels (L1-L4), sends Pushover + email alerts | 📬 SQS queue |

### 🧱 Infrastructure

| Resource | Purpose |
|----------|---------|
| 🪣 **S3 Bucket** | Stores 278-T filing PDFs |
| 🗄️ **DynamoDB Table** (`trump-pump-events`) | Stores all events (endorsements, stock trades, visits, catalysts) |
| 🐘 **Neon Postgres** | Stores computed signals for the web frontend |
| 📬 **SQS Queue** | Triggers signal-emitter when new events are written |
| 🔐 **SSM Parameters** | Secrets (API keys, Pushover tokens, Clerk, Resend, Neon) |
| 📊 **CloudWatch Logs** | Lambda execution logs |
| ⏰ **EventBridge Rules** | Triggers scanner (60s) and news-scanner (5 min) |

## ⚙️ Prerequisites

### 1. 🏗️ Install Terraform

```bash
brew tap hashicorp/tap
brew install hashicorp/tap/terraform
```

### 2. ☁️ Install AWS CLI

```bash
brew install awscli
```

### 3. 🔑 Configure AWS Credentials

```bash
aws configure
```

### 4. 🤖 Get an Anthropic API Key

Sign up at https://console.anthropic.com, add billing, and create an API key. 💳

### 5. 📱 Get a Pushover Account

Sign up at https://pushover.net ($5 one-time purchase). Create an application to get your API token. 🔔

## 🛠️ Setup

### 1. 📦 Install Dependencies

```bash
npm install
```

### 2. 🔒 Store Secrets in AWS SSM

```bash
aws ssm put-parameter \
  --name "/trump-pump/anthropic-api-key" \
  --value "sk-ant-YOUR_KEY_HERE" \
  --type SecureString

aws ssm put-parameter \
  --name "/trump-pump/pushover-group-key" \
  --value "YOUR_USER_OR_GROUP_KEY" \
  --type SecureString

aws ssm put-parameter \
  --name "/trump-pump/pushover-owner-key" \
  --value "YOUR_PERSONAL_USER_KEY" \
  --type SecureString

aws ssm put-parameter \
  --name "/trump-pump/pushover-api-token" \
  --value "YOUR_API_TOKEN" \
  --type SecureString

aws ssm put-parameter \
  --name "/trump-pump/resend-api-key" \
  --value "YOUR_RESEND_API_KEY" \
  --type SecureString

aws ssm put-parameter \
  --name "/trump-pump/clerk-secret-key" \
  --value "YOUR_CLERK_SECRET_KEY" \
  --type SecureString

aws ssm put-parameter \
  --name "/trump-pump/neon-database-url" \
  --value "YOUR_NEON_DATABASE_URL" \
  --type SecureString
```

### 3. 🚀 Build and Deploy

```bash
npm run package
cd terraform
terraform init
terraform apply
```

## 🔄 Updating

After making code changes: 🛠️

```bash
npm run package
cd terraform
terraform apply
```

## 💣 Tearing Down

```bash
cd terraform
terraform destroy
```

Then optionally clean up SSM secrets: 🧹

```bash
aws ssm delete-parameter --name "/trump-pump/anthropic-api-key"
aws ssm delete-parameter --name "/trump-pump/pushover-group-key"
aws ssm delete-parameter --name "/trump-pump/pushover-owner-key"
aws ssm delete-parameter --name "/trump-pump/pushover-api-token"
```

## 💸 Cost

This runs at near-zero cost: 🤑

- **Lambda** — free tier covers scanner easily 🆓
- **Claude Haiku** (scanner + news scanner) — ~$0.30/day 🪙
- **Claude Opus** (filing processor) — ~$0.10-0.50 per filing 💰
- **Resend** (email alerts) — free tier 📧
- **Neon Postgres** (signals DB) — free tier 🐘
- **DynamoDB** — PAY_PER_REQUEST, pennies 🪙
- **S3** — negligible 📦
- **Pushover** — $5 one-time 📱
- **CloudWatch Logs** — negligible 📊

Estimated monthly cost: **$0-10** depending on Trump's posting frequency and filing volume. 🤑🚀📈
