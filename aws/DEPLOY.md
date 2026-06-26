# AWS deployment checklist — Gangsheet Builder

Stack: Next.js app on **EC2/ECS** · **RDS/Aurora PostgreSQL** (IAM auth) · **S3** (private, presigned).
No static AWS keys and no static DB password are used — everything goes through the instance role.

## 1. Database (one-time)
Connect as the master user (`postgres`, password auth) and run the schema, then
create the IAM app user:

```bash
psql "postgresql://postgres:MASTER_PW@database-1.cluster-xxxx.us-east-1.rds.amazonaws.com:5432/postgres?sslmode=require" \
  -f db/schema.sql
```
```sql
CREATE USER gangsheet_app LOGIN;          -- no password; IAM only
GRANT rds_iam TO gangsheet_app;
GRANT ALL ON SCHEMA public TO gangsheet_app;
GRANT ALL ON ALL TABLES IN SCHEMA public TO gangsheet_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO gangsheet_app;
```
- Ensure **IAM database authentication** is enabled on the cluster.
- The app's security group must allow inbound 5432 from the EC2/ECS security group.

## 2. IAM role (attach to the EC2 instance / ECS task role)
Use `aws/iam-policy.json`. Replace:
- `ACCOUNT_ID` — your AWS account id.
- `DB_RESOURCE_ID` — the cluster's **dbi resource id** (`aws rds describe-db-clusters --query 'DBClusters[].DbClusterResourceId'`). The `dbuser` is `gangsheet_app`.

## 3. S3 bucket CORS (required — exports break without it)
```bash
aws s3api put-bucket-cors --bucket gangsheet-storage \
  --cors-configuration file://aws/s3-cors.json
```
Edit `AllowedOrigins` in `aws/s3-cors.json` to your real domain first.

## 4. Environment (see .env.example)
```
AWS_REGION=us-east-1
S3_BUCKET=gangsheet-storage
DB_AUTH=iam
DB_HOST=database-1.cluster-xxxx.us-east-1.rds.amazonaws.com
DB_PORT=5432
DB_NAME=postgres
DB_USER=gangsheet_app
AUTH_SECRET=<64+ random hex>     # already generated into .env.local
ADMIN_EMAILS=shanimughalx342@gmail.com
# Optional hardening: DB_CA_CERT=<contents of the RDS global CA bundle PEM>
#   download: https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

## 5. Verify on the box
```
GET /api/health/db   ->   { "db": true, "s3Configured": true, "authMode": "iam" }
```

## Local development
There is no access to a private Aurora cluster from a laptop. For local work run
Postgres in Docker and use password mode:
```
DB_AUTH=password
DATABASE_URL=postgres://postgres:postgres@localhost:5432/gangsheet
DB_SSL=disable
```
Then `psql ... -f db/schema.sql` against it.
