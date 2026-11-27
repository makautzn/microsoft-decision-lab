import { DECISION_MODEL_NAME, ENTRA_SCOPE, ROLES } from '../constants';
import type { WireOptions } from '../decision/wire';

export const SNIPPET_LANGUAGES = [
  { id: 'curl', label: 'curl (bash)' },
  { id: 'powershell', label: 'PowerShell' },
  { id: 'python', label: 'Python' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'csharp', label: 'C#' },
] as const;

export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number]['id'];
export type SnippetAuth = 'entra' | 'apiKey';

export interface SnippetOptions {
  language: SnippetLanguage;
  auth: SnippetAuth;
  /** Resource endpoint. A placeholder is written when it is missing or blank. */
  endpoint?: string | null;
  /** Deployment name. A placeholder is written when it is missing or blank. */
  deployment?: string | null;
  wire?: Partial<WireOptions>;
}

export const ENDPOINT_PLACEHOLDER = 'https://<your-resource>.services.ai.azure.com';
export const DEPLOYMENT_PLACEHOLDER = '<your-deployment-name>';

/** Written in place of image data too long to read; the comment above the request tells the reader to swap it back. */
export const IMAGE_DATA_PLACEHOLDER = '<BASE64_IMAGE_DATA>';
export const MAX_INLINE_IMAGE_CHARS = 120;

/** Every snippet reads the API key from this variable. A key is never written into a snippet. */
export const API_KEY_ENV_VAR = 'DECISION_API_KEY';

/** `az account get-access-token --resource` takes the scope without its `/.default` suffix. */
export const ENTRA_RESOURCE = ENTRA_SCOPE.replace(/\/\.default$/, '');

/** The endpoint as written into a snippet: trimmed, without trailing slashes, and empty when there is none. */
export function cleanEndpoint(endpoint: string | null | undefined): string {
  let text = (endpoint ?? '').trim();
  while (text.endsWith('/')) text = text.slice(0, -1);
  return text;
}

/** The deployment name as written into a snippet: trimmed, and empty when there is none. */
export function cleanDeployment(deployment: string | null | undefined): string {
  return (deployment ?? '').trim();
}

const FILE_NAMES: Record<SnippetLanguage, string> = {
  curl: 'decide.sh',
  powershell: 'decide.ps1',
  python: 'decide.py',
  typescript: 'decide.ts',
  csharp: 'Program.cs',
};

const RUN_INSTRUCTIONS: Record<SnippetLanguage, string> = {
  curl: 'Save as decide.sh and run: bash decide.sh',
  powershell: 'Save as decide.ps1 and run: ./decide.ps1',
  python: 'Save as decide.py and run: python decide.py',
  typescript: 'Save as decide.ts and run: npx tsx decide.ts',
  csharp: 'Save as Program.cs in a console project (dotnet new console) and run: dotnet run',
};

export function snippetFileName(language: SnippetLanguage): string {
  return FILE_NAMES[language];
}

/** The one-line comment every snippet starts with, without the comment marker. */
export function snippetSummary(language: SnippetLanguage): string {
  return `Calls ${DECISION_MODEL_NAME} with the request below. ${RUN_INSTRUCTIONS[language]}`;
}

const USES_AZURE_CLI: ReadonlySet<SnippetLanguage> = new Set(['curl', 'powershell']);

/** Short, plain lines to show next to a snippet: tools to install and what to set up before it runs. */
export function snippetPrerequisites(language: SnippetLanguage, auth: SnippetAuth): string[] {
  const entra = auth === 'entra';
  const lines: string[] = [];

  switch (language) {
    case 'curl':
      lines.push('bash and curl 7.76 or newer');
      break;
    case 'powershell':
      lines.push('PowerShell 5.1 or newer');
      break;
    case 'python':
      lines.push(
        'Python 3.9 or newer',
        entra ? 'pip install requests azure-identity' : 'pip install requests',
      );
      break;
    case 'typescript':
      lines.push('Node.js 18 or newer');
      if (entra) lines.push('npm install @azure/identity');
      break;
    case 'csharp':
      lines.push('.NET 8 SDK or newer');
      if (entra) lines.push('dotnet add package Azure.Identity');
      break;
  }

  if (entra) {
    lines.push(USES_AZURE_CLI.has(language) ? 'Azure CLI, then: az login' : 'az login');
    lines.push(`The ${ROLES.call} role on the resource`);
  } else if (language === 'curl') {
    lines.push(`export ${API_KEY_ENV_VAR}='<your-api-key>'`);
  } else if (language === 'powershell') {
    lines.push(`$env:${API_KEY_ENV_VAR} = '<your-api-key>'`);
  } else {
    lines.push(`Set the ${API_KEY_ENV_VAR} environment variable to your API key`);
  }
  return lines;
}

/** Two sentences to show beside a snippet: what to replace, and how it signs in without embedding a secret. */
export function snippetNote(
  auth: SnippetAuth,
  options: Pick<SnippetOptions, 'endpoint' | 'deployment'>,
): string {
  const placeholders = [
    cleanEndpoint(options.endpoint) === '' && 'endpoint',
    cleanDeployment(options.deployment) === '' && 'deployment name',
  ].filter((name): name is string => name !== false);

  const request =
    placeholders.length === 0
      ? 'This snippet sends the same request as the editor, to your endpoint and deployment.'
      : `This snippet sends the same request as the editor; replace the ${placeholders.join(' and ')} ${
          placeholders.length === 1 ? 'placeholder' : 'placeholders'
        } with your own.`;
  const secret =
    auth === 'apiKey'
      ? `The API key is read from ${API_KEY_ENV_VAR} and never embedded.`
      : 'No secret is embedded: the token comes from your Microsoft Entra sign-in.';
  return `${request} ${secret}`;
}
