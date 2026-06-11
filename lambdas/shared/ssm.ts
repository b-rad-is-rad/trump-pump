import { SSMClient, GetParameterCommand, PutParameterCommand } from "@aws-sdk/client-ssm";

const ssm = new SSMClient({});

export async function getSSMParam(name: string, decrypt = false): Promise<string | null> {
  try {
    const result = await ssm.send(
      new GetParameterCommand({ Name: name, WithDecryption: decrypt })
    );
    return result.Parameter?.Value ?? null;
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
