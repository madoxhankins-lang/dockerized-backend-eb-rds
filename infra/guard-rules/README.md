# Guard rule provenance

These six rules are copied unchanged from the official [AWS Guard Rules Registry](https://github.com/aws-cloudformation/aws-guard-rules-registry), commit `7f7340c26ae5d5e8874651dbffeb12e0e9f505b6`, under `rules/aws/amazon_ec2`, `rules/aws/amazon_rds`, and `rules/aws/amazon_s3`.

They cover open-to-world ingress, RDS public access and storage encryption, and S3 bucket public-access blocking, server-side encryption and versioning. They are a selected subset, not a complete security or compliance audit. Rules with no matching resources are skipped normally. Upstream uses the Apache License 2.0; see the included LICENSE file.

Run with the approved official cfn-guard 3.4.0 binary:

```powershell
cfn-guard validate --rules infra/guard-rules --data infra/main.json --output-format json --show-summary none
cfn-guard validate --rules infra/guard-rules --data infra/bootstrap.json --output-format json --show-summary none
```
