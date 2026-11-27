import { ENTRA_SCOPE } from '../constants';
import {
  bashSingleQuoted,
  csharpRawString,
  escapeNonAscii,
  powershellSingleQuoted,
  prettyJson,
  stringLiteral,
  toPythonLiteral,
  toTypeScriptLiteral,
  type JsonValue,
} from './literals';
import { API_KEY_ENV_VAR, ENTRA_RESOURCE, snippetSummary, type SnippetAuth } from './meta';

/** Everything the per-language generators need, already resolved. */
export interface SnippetContext {
  url: string;
  /** The wire body, with long image data replaced by a placeholder. */
  body: JsonValue;
  auth: SnippetAuth;
  /** True when image data was replaced, so the snippet must tell the reader to put it back. */
  imagesRedacted: boolean;
}

const IMAGE_NOTE = 'Replace each <BASE64_IMAGE_DATA> with the base64 of the matching image.';

type Line = string | false;

function join(lines: readonly Line[]): string {
  return `${lines.filter((line): line is string => line !== false).join('\n')}\n`;
}

export function curlSnippet({ url, body, auth, imagesRedacted }: SnippetContext): string {
  const entra = auth === 'entra';
  return join([
    `# ${snippetSummary('curl')}`,
    'set -euo pipefail',
    '',
    `URL=${bashSingleQuoted(url)}`,
    entra
      ? `TOKEN="$(az account get-access-token --resource ${ENTRA_RESOURCE} --query accessToken -o tsv)"`
      : `API_KEY="\${${API_KEY_ENV_VAR}:?Set ${API_KEY_ENV_VAR} to your API key}"`,
    '',
    imagesRedacted && `# ${IMAGE_NOTE}`,
    'curl -sS --fail-with-body "$URL" \\',
    entra ? '  -H "Authorization: Bearer $TOKEN" \\' : '  -H "api-key: $API_KEY" \\',
    "  -H 'Content-Type: application/json' \\",
    "  --data-binary @- <<'JSON'",
    prettyJson(body),
    'JSON',
    'echo',
  ]);
}

export function powershellSnippet({ url, body, auth, imagesRedacted }: SnippetContext): string {
  const entra = auth === 'entra';
  const json = prettyJson(body);
  const ascii = escapeNonAscii(json);
  return join([
    `# ${snippetSummary('powershell')}`,
    "$ErrorActionPreference = 'Stop'",
    '',
    `$url = ${powershellSingleQuoted(url)}`,
    ...(entra
      ? [
          `$token = az account get-access-token --resource ${ENTRA_RESOURCE} --query accessToken -o tsv`,
          "if (-not $token) { throw 'No access token. Run az login first.' }",
          '$headers = @{ Authorization = "Bearer $token" }',
        ]
      : [
          `$apiKey = $env:${API_KEY_ENV_VAR}`,
          `if (-not $apiKey) { throw 'Set the ${API_KEY_ENV_VAR} environment variable to your API key.' }`,
          "$headers = @{ 'api-key' = $apiKey }",
        ]),
    '',
    ascii !== json &&
      '# Characters outside ASCII are written as \\uXXXX escapes, which JSON reads back unchanged.',
    imagesRedacted && `# ${IMAGE_NOTE}`,
    "$body = @'",
    ascii,
    "'@",
    '',
    'try {',
    "    $response = Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $body",
    '} catch {',
    '    throw "Request failed: $($_.Exception.Message) $($_.ErrorDetails.Message)"',
    '}',
    '',
    'foreach ($answer in $response.answers.PSObject.Properties) {',
    '    "$($answer.Name): $($answer.Value | ConvertTo-Json -Depth 10 -Compress)"',
    '}',
    '"usage: $($response.usage | ConvertTo-Json -Depth 10 -Compress)"',
  ]);
}

export function pythonSnippet({ url, body, auth, imagesRedacted }: SnippetContext): string {
  const entra = auth === 'entra';
  return join([
    `# ${snippetSummary('python')}`,
    'import json',
    !entra && 'import os',
    '',
    'import requests',
    entra && 'from azure.identity import DefaultAzureCredential',
    '',
    `url = ${stringLiteral(url)}`,
    entra
      ? `token = DefaultAzureCredential().get_token(${stringLiteral(ENTRA_SCOPE)}).token`
      : `api_key = os.environ[${stringLiteral(API_KEY_ENV_VAR)}]`,
    '',
    imagesRedacted && `# ${IMAGE_NOTE}`,
    `body = ${toPythonLiteral(body)}`,
    '',
    'response = requests.post(',
    '    url,',
    entra
      ? '    headers={"Authorization": f"Bearer {token}"},'
      : '    headers={"api-key": api_key},',
    '    json=body,',
    '    timeout=60,',
    ')',
    'if not response.ok:',
    '    raise RuntimeError(f"HTTP {response.status_code}: {response.text}")',
    '',
    'result = response.json()',
    'for name, answer in result["answers"].items():',
    '    print(f"{name}: {json.dumps(answer)}")',
    'print("usage:", json.dumps(result.get("usage")))',
  ]);
}

export function typescriptSnippet({ url, body, auth, imagesRedacted }: SnippetContext): string {
  const entra = auth === 'entra';
  return join([
    `// ${snippetSummary('typescript')}`,
    entra && 'import { DefaultAzureCredential } from "@azure/identity";',
    entra && '',
    `const url = ${stringLiteral(url)};`,
    '',
    imagesRedacted && `// ${IMAGE_NOTE}`,
    `const body = ${toTypeScriptLiteral(body)};`,
    '',
    'async function main(): Promise<void> {',
    ...(entra
      ? [
          `  const token = (await new DefaultAzureCredential().getToken(${stringLiteral(ENTRA_SCOPE)})).token;`,
          '  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };',
        ]
      : [
          `  const apiKey = process.env.${API_KEY_ENV_VAR};`,
          `  if (!apiKey) throw new Error(${stringLiteral(`Set the ${API_KEY_ENV_VAR} environment variable to your API key.`)});`,
          '  const headers = { "api-key": apiKey, "Content-Type": "application/json" };',
        ]),
    '  const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });',
    '  const text = await response.text();',
    '  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text}`);',
    '',
    '  const result = JSON.parse(text);',
    '  for (const [name, answer] of Object.entries(result.answers)) {',
    '    console.log(`${name}: ${JSON.stringify(answer)}`);',
    '  }',
    '  console.log(`usage: ${JSON.stringify(result.usage)}`);',
    '}',
    '',
    'main().catch((error) => {',
    '  console.error(error);',
    '  process.exitCode = 1;',
    '});',
  ]);
}

export function csharpSnippet({ url, body, auth, imagesRedacted }: SnippetContext): string {
  const entra = auth === 'entra';
  return join([
    `// ${snippetSummary('csharp')}`,
    entra && 'using System.Net.Http.Headers;',
    'using System.Text;',
    'using System.Text.Json;',
    entra && 'using Azure.Core;',
    entra && 'using Azure.Identity;',
    '',
    `var url = ${stringLiteral(url)};`,
    ...(entra
      ? [
          'var token = new DefaultAzureCredential()',
          `    .GetToken(new TokenRequestContext(new[] { ${stringLiteral(ENTRA_SCOPE)} }))`,
          '    .Token;',
        ]
      : [
          `var apiKey = Environment.GetEnvironmentVariable(${stringLiteral(API_KEY_ENV_VAR)})`,
          `    ?? throw new InvalidOperationException(${stringLiteral(`Set the ${API_KEY_ENV_VAR} environment variable to your API key.`)});`,
        ]),
    '',
    imagesRedacted && `// ${IMAGE_NOTE}`,
    `var body = ${csharpRawString(prettyJson(body))};`,
    '',
    'using var client = new HttpClient();',
    entra
      ? 'client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);'
      : 'client.DefaultRequestHeaders.Add("api-key", apiKey);',
    '',
    'using var response = await client.PostAsync(url, new StringContent(body, Encoding.UTF8, "application/json"));',
    'var text = await response.Content.ReadAsStringAsync();',
    'if (!response.IsSuccessStatusCode)',
    '{',
    '    throw new HttpRequestException($"HTTP {(int)response.StatusCode}: {text}");',
    '}',
    '',
    'using var result = JsonDocument.Parse(text);',
    'foreach (var answer in result.RootElement.GetProperty("answers").EnumerateObject())',
    '{',
    '    Console.WriteLine($"{answer.Name}: {answer.Value.GetRawText()}");',
    '}',
    'if (result.RootElement.TryGetProperty("usage", out var usage))',
    '{',
    '    Console.WriteLine($"usage: {usage.GetRawText()}");',
    '}',
  ]);
}
