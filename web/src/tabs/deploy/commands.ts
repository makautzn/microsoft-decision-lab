import { DEPLOYMENT_NAME_PATTERN } from '@shared/api';
import {
  DECISION_API_PATH,
  DECISION_MODEL_NAME,
  DEPLOYMENT_TYPES,
  ENTRA_SCOPE,
  ROLES,
} from '@shared/constants';
import { decisionUrl, normalizeEndpoint } from '@shared/endpoint';

export type Shell = 'bash' | 'powershell' | 'cmd';

export const SHELLS = [
  { value: 'bash', label: 'bash' },
  { value: 'powershell', label: 'PowerShell' },
  { value: 'cmd', label: 'cmd' },
] as const satisfies readonly { value: Shell; label: string }[];

export type CommandField =
  | 'account'
  | 'resourceGroup'
  | 'deployment'
  | 'sku'
  | 'capacity'
  | 'assignee'
  | 'scope'
  | 'endpoint'
  | 'tenantId';

export interface CommandIssue {
  field: CommandField;
  /** Names the problem and the fix. */
  message: string;
}

export interface CommandResult {
  /** False while a value is missing or invalid. The command is still returned, with placeholders, so it can be previewed. */
  ok: boolean;
  command: string;
  issues: CommandIssue[];
}

export type RoleKey = keyof typeof ROLES;

export interface DeployCommandInput {
  account: string;
  resourceGroup: string;
  deployment: string;
  sku: string;
  capacity: string | number;
  shell: Shell;
}

export type DeployValues = Omit<DeployCommandInput, 'shell'>;

export interface RoleCommandInput {
  role: RoleKey;
  /** A user sign-in name, an object ID or a service principal name. */
  assignee: string;
  account: string;
  resourceGroup: string;
  /** A resource ID. When empty, the command looks up the Foundry resource's ID. */
  scope?: string;
  shell: Shell;
}

export interface EndpointCommandInput {
  account: string;
  resourceGroup: string;
  shell: Shell;
}

export interface TestCommandInput {
  endpoint: string;
  deployment: string;
  shell: Shell;
  /** The key the lab server uses for the question text. */
  questionKey?: 'instructions' | 'question';
}

// Placeholders are left bare on purpose: pasting one unchanged fails in the shell before anything reaches Azure.
const PLACEHOLDER = {
  account: '<ACCOUNT>',
  resourceGroup: '<RESOURCE_GROUP>',
  deployment: '<DEPLOYMENT_NAME>',
  sku: '<SKU>',
  capacity: '<CAPACITY>',
  assignee: '<ASSIGNEE>',
  scope: '<SCOPE>',
  tenantId: '<TENANT_ID>',
  endpointUrl: `https://<RESOURCE>.services.ai.azure.com${DECISION_API_PATH}`,
} as const;

const CONTINUATION: Record<Shell, string> = { bash: '\\', powershell: '`', cmd: '^' };

// Words made only of these characters need no quoting. PowerShell words must start with a letter so they never parse as numbers.
const BARE_WORD: Record<Shell, RegExp> = {
  bash: /^[A-Za-z0-9_][A-Za-z0-9_.:/@+=-]*$/,
  powershell: /^[A-Za-z_][A-Za-z0-9_.-]*$/,
  cmd: /^[A-Za-z0-9_][A-Za-z0-9_.:/@+-]*$/,
};

const TOKEN_RESOURCE = ENTRA_SCOPE.replace(/\/\.default$/, '');

const TENANT_GUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const TENANT_DOMAIN =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

const SAMPLE_BODY = {
  state:
    'Shipment 4417 was rebooked to a new consignee two hours before pickup. The declared value is 9,800 EUR and the customer has used this lane before.',
  question: 'Should a person review this shipment before it is released?',
  criteria: {
    true: 'Something about the shipment looks unusual.',
    false: 'The shipment looks routine.',
  },
} as const;

function quoteForCmd(value: string): string {
  let quoted = '"';
  let backslashes = 0;
  for (const char of value) {
    if (char === '\\') {
      backslashes += 1;
      continue;
    }
    // Backslashes only need doubling when they sit in front of a quote, which includes the closing one.
    quoted +=
      char === '"' ? '\\'.repeat(backslashes * 2 + 1) + char : '\\'.repeat(backslashes) + char;
    backslashes = 0;
  }
  return `${quoted}${'\\'.repeat(backslashes * 2)}"`;
}

/**
 * Quotes a value as one literal argument: single quotes for bash and PowerShell, double quotes for cmd.
 * cmd cannot quote `"` or `%` reliably, so the builders refuse values that contain them.
 */
export function shellQuote(value: string, shell: Shell): string {
  switch (shell) {
    case 'bash':
      return `'${value.replaceAll("'", "'\\''")}'`;
    case 'powershell':
      // PowerShell reads the typographic single quotes as quotes too, and a doubled quote is a literal one.
      return `'${value.replace(/['\u2018\u2019\u201A\u201B]/g, (quote) => quote + quote)}'`;
    case 'cmd':
      return quoteForCmd(value);
  }
}

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029) return true;
  }
  return false;
}

/** Why a value cannot be put on one command line for this shell, or null. Completes "The <name> …". */
function unquotableReason(value: string, shell: Shell): string | null {
  if (hasControlCharacter(value)) return 'contains a line break or control character. Remove it.';
  if (shell === 'cmd' && /["%]/.test(value)) {
    return 'contains a " or % character, which cmd cannot quote safely. Remove it, or switch to bash or PowerShell.';
  }
  return null;
}

function word(value: string, shell: Shell): string {
  return BARE_WORD[shell].test(value) ? value : shellQuote(value, shell);
}

function joinLines(lines: readonly string[], shell: Shell): string {
  const marker = CONTINUATION[shell];
  return lines
    .map((line, index) => (index < lines.length - 1 ? `${line} ${marker}` : line))
    .join('\n');
}

interface TextRule {
  field: CommandField;
  noun: string;
  missing: string;
  placeholder: string;
}

function resolveText(raw: string, rule: TextRule, shell: Shell, issues: CommandIssue[]): string {
  const value = raw.trim();
  if (value === '') {
    issues.push({ field: rule.field, message: rule.missing });
    return rule.placeholder;
  }
  const reason = unquotableReason(value, shell);
  if (reason !== null) {
    issues.push({ field: rule.field, message: `The ${rule.noun} ${reason}` });
    return rule.placeholder;
  }
  return word(value, shell);
}

const ACCOUNT_RULE: TextRule = {
  field: 'account',
  noun: 'resource name',
  missing: 'Enter the Foundry resource name.',
  placeholder: PLACEHOLDER.account,
};

const RESOURCE_GROUP_RULE: TextRule = {
  field: 'resourceGroup',
  noun: 'resource group name',
  missing: 'Enter the resource group name.',
  placeholder: PLACEHOLDER.resourceGroup,
};

function deploymentProblem(value: string): string | null {
  if (value === '') return `Enter a deployment name, for example ${DECISION_MODEL_NAME}.`;
  if (!DEPLOYMENT_NAME_PATTERN.test(value)) {
    return 'Start with a letter or number, then use only letters, numbers, dots, hyphens or underscores (up to 128 characters). The lab cannot connect to other names.';
  }
  return null;
}

function resolveDeployment(raw: string, shell: Shell, issues: CommandIssue[]): string {
  const value = raw.trim();
  const problem = deploymentProblem(value);
  if (problem !== null) {
    issues.push({ field: 'deployment', message: problem });
    return PLACEHOLDER.deployment;
  }
  return word(value, shell);
}

function resolveCapacity(raw: string | number, issues: CommandIssue[]): string {
  const text = typeof raw === 'number' ? String(raw) : raw.trim();
  if (text === '') {
    issues.push({ field: 'capacity', message: 'Enter the capacity: a whole number of 1 or more.' });
    return PLACEHOLDER.capacity;
  }
  const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < 1) {
    issues.push({
      field: 'capacity',
      message: 'Capacity must be a whole number of 1 or more, for example 1.',
    });
    return PLACEHOLDER.capacity;
  }
  return String(value);
}

function resolveSku(raw: string, issues: CommandIssue[]): string {
  const value = raw.trim();
  if (!(DEPLOYMENT_TYPES as readonly string[]).includes(value)) {
    issues.push({ field: 'sku', message: 'Choose Global Standard or Data Zone Standard.' });
    return PLACEHOLDER.sku;
  }
  return value;
}

export function buildDeployCommand(input: DeployCommandInput): CommandResult {
  const { shell } = input;
  const issues: CommandIssue[] = [];
  const account = resolveText(input.account, ACCOUNT_RULE, shell, issues);
  const resourceGroup = resolveText(input.resourceGroup, RESOURCE_GROUP_RULE, shell, issues);
  const deployment = resolveDeployment(input.deployment, shell, issues);
  const sku = resolveSku(input.sku, issues);
  const capacity = resolveCapacity(input.capacity, issues);

  const command = joinLines(
    [
      'az cognitiveservices account deployment create',
      `  --name ${account}`,
      `  --resource-group ${resourceGroup}`,
      `  --deployment-name ${deployment}`,
      `  --model-name ${DECISION_MODEL_NAME}`,
      '  --model-format Microsoft',
      '  --model-version 1',
      `  --sku-name ${sku}`,
      `  --sku-capacity ${capacity}`,
    ],
    shell,
  );
  return { ok: issues.length === 0, command, issues };
}

function accountShow(account: string, resourceGroup: string, query: string): string {
  return `az cognitiveservices account show --name ${account} --resource-group ${resourceGroup} --query ${query} --output tsv`;
}

export function buildEndpointCommand(input: EndpointCommandInput): CommandResult {
  const { shell } = input;
  const issues: CommandIssue[] = [];
  const account = resolveText(input.account, ACCOUNT_RULE, shell, issues);
  const resourceGroup = resolveText(input.resourceGroup, RESOURCE_GROUP_RULE, shell, issues);
  const command = joinLines(
    [
      'az cognitiveservices account show',
      `  --name ${account}`,
      `  --resource-group ${resourceGroup}`,
      '  --query properties.endpoint',
      '  --output tsv',
    ],
    shell,
  );
  return { ok: issues.length === 0, command, issues };
}

export function buildRoleCommand(input: RoleCommandInput): CommandResult {
  const { shell } = input;
  const issues: CommandIssue[] = [];
  const role = word(ROLES[input.role], shell);
  const assignee = resolveText(
    input.assignee,
    {
      field: 'assignee',
      noun: 'assignee',
      missing:
        'Enter who gets the role: a user sign-in name, an object ID or a service principal name.',
      placeholder: PLACEHOLDER.assignee,
    },
    shell,
    issues,
  );

  // The lookup that finds the resource ID runs before the assignment, so each shell needs its own form of it.
  const lookup: string[] = [];
  let scope: string;
  const explicitScope = (input.scope ?? '').trim();
  if (explicitScope !== '') {
    scope = resolveText(
      explicitScope,
      { field: 'scope', noun: 'scope', missing: '', placeholder: PLACEHOLDER.scope },
      shell,
      issues,
    );
  } else {
    const account = resolveText(input.account, ACCOUNT_RULE, shell, issues);
    const resourceGroup = resolveText(input.resourceGroup, RESOURCE_GROUP_RULE, shell, issues);
    if (shell === 'cmd') {
      // The lookup sits inside single quotes in a for loop, so a ' in a name would end it early.
      for (const rule of [ACCOUNT_RULE, RESOURCE_GROUP_RULE]) {
        const raw = (rule.field === 'account' ? input.account : input.resourceGroup).trim();
        if (raw.includes("'") && !issues.some((issue) => issue.field === rule.field)) {
          issues.push({
            field: rule.field,
            message: `The ${rule.noun} contains a ' character, which the scope lookup in cmd cannot handle. Remove it, or switch to bash or PowerShell.`,
          });
        }
      }
    }
    const show = accountShow(account, resourceGroup, 'id');
    switch (shell) {
      case 'bash':
        scope = `"$(${show})"`;
        break;
      case 'powershell':
        lookup.push(`$scope = ${show}`);
        scope = '$scope';
        break;
      case 'cmd':
        lookup.push(`for /f "delims=" %i in ('${show}') do set "SCOPE=%i"`);
        scope = '"%SCOPE%"';
        break;
    }
  }

  const assignment = joinLines(
    [
      'az role assignment create',
      `  --assignee ${assignee}`,
      `  --role ${role}`,
      `  --scope ${scope}`,
    ],
    shell,
  );
  return { ok: issues.length === 0, command: [...lookup, assignment].join('\n'), issues };
}

export function buildLoginCommand(input: { tenantId?: string } = {}): CommandResult {
  const tenant = (input.tenantId ?? '').trim();
  if (tenant === '') return { ok: true, command: 'az login', issues: [] };
  if (!TENANT_GUID.test(tenant) && !TENANT_DOMAIN.test(tenant)) {
    return {
      ok: false,
      command: `az login --tenant ${PLACEHOLDER.tenantId}`,
      issues: [
        {
          field: 'tenantId',
          message:
            'Enter a tenant ID (a GUID) or a domain such as contoso.onmicrosoft.com, or leave this empty.',
        },
      ],
    };
  }
  return { ok: true, command: `az login --tenant ${tenant}`, issues: [] };
}

/** A minimal call to the Decision API with a Microsoft Entra token. No credential value ever appears in the output. */
export function buildTestCommand(input: TestCommandInput): CommandResult {
  const { shell } = input;
  const issues: CommandIssue[] = [];

  const endpoint = normalizeEndpoint(input.endpoint);
  let url: string = PLACEHOLDER.endpointUrl;
  if (endpoint.ok) {
    url = word(decisionUrl(endpoint.resourceRoot), shell);
  } else {
    issues.push({ field: 'endpoint', message: `${endpoint.message} ${endpoint.hint}` });
  }

  const deploymentName = input.deployment.trim();
  const deploymentIssue = deploymentProblem(deploymentName);
  if (deploymentIssue !== null) issues.push({ field: 'deployment', message: deploymentIssue });

  // The name has already passed the deployment pattern, so the JSON holds no character any of the shells treats as special.
  const json = JSON.stringify({
    model: deploymentIssue === null ? deploymentName : PLACEHOLDER.deployment,
    state: SAMPLE_BODY.state,
    questions: {
      needs_review: {
        type: 'noul',
        [input.questionKey ?? 'instructions']: SAMPLE_BODY.question,
        criteria: SAMPLE_BODY.criteria,
      },
    },
  });
  const token = `az account get-access-token --resource ${TOKEN_RESOURCE} --query accessToken --output tsv`;

  let command: string;
  switch (shell) {
    case 'bash':
      command = [
        `TOKEN=$(${token})`,
        joinLines(
          [
            'curl --silent --show-error --include',
            '  --request POST',
            `  --url ${url}`,
            `  --header ${shellQuote('Content-Type: application/json', shell)}`,
            '  --header "Authorization: Bearer $TOKEN"',
            `  --data ${shellQuote(json, shell)}`,
          ],
          shell,
        ),
      ].join('\n');
      break;
    case 'powershell':
      command = [
        `$token = ${token}`,
        `$body = ${shellQuote(json, shell)}`,
        joinLines(
          [
            'Invoke-RestMethod -Method Post',
            `  -Uri ${url}`,
            '  -Headers @{ Authorization = "Bearer $token" }',
            "  -ContentType 'application/json'",
            '  -Body $body | ConvertTo-Json -Depth 10',
          ],
          shell,
        ),
      ].join('\n');
      break;
    case 'cmd':
      command = [
        `for /f "delims=" %i in ('${token}') do set "TOKEN=%i"`,
        joinLines(
          [
            'curl --silent --show-error --include',
            '  --request POST',
            `  --url ${url}`,
            '  --header "Content-Type: application/json"',
            '  --header "Authorization: Bearer %TOKEN%"',
            `  --data ${shellQuote(json, shell)}`,
          ],
          shell,
        ),
      ].join('\n');
      break;
  }
  return { ok: issues.length === 0, command, issues };
}

export function detectShell(userAgent: string): Shell {
  return /windows/i.test(userAgent) ? 'powershell' : 'bash';
}
