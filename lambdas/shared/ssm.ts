import { SSMClient, GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

const ssm = new SSMClient({});

// Cache for encrypted (decrypt=true) params — these are secrets that never
// change during a Lambda's lifetime. Avoids repeated KMS Decrypt calls.
const secretCache = new Map<string, string | null>();

export async function getSSMParam(name: string, decrypt = false): Promise<string | null> {
  if (decrypt && secretCache.has(name)) {
    return secretCache.get(name)!;
  }

  try {
    const result = await ssm.send(
      new GetParameterCommand({ Name: name, WithDecryption: decrypt })
    );
    const value = result.Parameter?.Value ?? null;

    if (decrypt) {
      secretCache.set(name, value);
    }

    return value;
  } catch {
    return null;
  }
}

export async function putSSMParam(name: string, value: string): Promise<void> {
  await ssm.send(
    new PutParameterCommand({
      Name: name,
      Value: value,
      Type: "String",
      Overwrite: true,
    })
  );
}
