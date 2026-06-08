# 🚀💰 Trump Pump 💰🚀

![Trump Pump](images/trump_big_brain.png)

A multi-signal trading intelligence system that monitors Trump's financial activity and public statements to detect stock-moving events. 📈🔥

## 🏗️ Architecture

This is a monorepo containing multiple Lambda functions deployed via Terraform to AWS. 🏛️☁️

### 🤖 Lambdas

| Lambda | Description | Trigger |
|--------|-------------|---------|
| 📡 [**Scanner**](lambdas/scanner/) | Monitors Truth Social posts for stock sentiment in real-time | ⏰ EventBridge (every 60s) |
| 📄 [**Filing Processor**](lambdas/filing-processor/) | Extracts $500K+ trades from OGE 278-T financial disclosure PDFs | 🔧 Manual invocation |

### 🧱 Infrastructure

| Resource | Purpose |
|----------|---------|
| 🪣 **S3 Bucket** | Stores 278-T filing PDFs |
| 🗄️ **DynamoDB Table** | Stores extracted trade records |
| 🔐 **SSM Parameters** | Secrets (API keys, Pushover tokens) |
| 📊 **CloudWatch Logs** | Lambda execution logs |
| ⏰ **EventBridge Rule** | Triggers scanner every 60 seconds |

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
- **Claude Haiku** (scanner) — ~$0.30/day 🪙
- **Claude Opus** (filing processor) — ~$0.10-0.50 per filing 💰
- **DynamoDB** — PAY_PER_REQUEST, pennies 🪙
- **S3** — negligible 📦
- **Pushover** — $5 one-time 📱
- **CloudWatch Logs** — negligible 📊

Estimated monthly cost: **$0-10** depending on Trump's posting frequency and filing volume. 🤑🚀📈
