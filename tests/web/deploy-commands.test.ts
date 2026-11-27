import { describe, expect, it } from 'vitest';
import {
  buildDeployCommand,
  buildEndpointCommand,
  buildLoginCommand,
  buildRoleCommand,
  buildTestCommand,
  detectShell,
  shellQuote,
  type CommandResult,
  type DeployCommandInput,
  type Shell,
} from '../../web/src/tabs/deploy/commands';

const ALL_SHELLS: readonly Shell[] = ['bash', 'powershell', 'cmd'];

const valid: Omit<DeployCommandInput, 'shell'> = {
  account: 'contoso-foundry',
  resourceGroup: 'rg-decision',
  deployment: 'Microsoft-Decision-1.1',
  sku: 'GlobalStandard',
  capacity: '1',
};

function issueFields(result: CommandResult): string[] {
  return result.issues.map((issue) => issue.field);
}

function issueMessage(result: CommandResult, field: string): string {
  return result.issues.find((issue) => issue.field === field)?.message ?? '';
}

describe('shellQuote', () => {
  const cases: ReadonlyArray<
    readonly [label: string, value: string, expected: Record<Shell, string>]
  > = [
    [
      'spaces',
      'rg decision',
      { bash: "'rg decision'", powershell: "'rg decision'", cmd: '"rg decision"' },
    ],
    ['single quotes', "it's", { bash: "'it'\\''s'", powershell: "'it''s'", cmd: '"it\'s"' }],
    [
      'double quotes',
      'say "hi"',
      { bash: '\'say "hi"\'', powershell: '\'say "hi"\'', cmd: '"say \\"hi\\""' },
    ],
    [
      'dollar signs',
      '$(whoami) $HOME',
      { bash: "'$(whoami) $HOME'", powershell: "'$(whoami) $HOME'", cmd: '"$(whoami) $HOME"' },
    ],
    ['backticks', 'a`b', { bash: "'a`b'", powershell: "'a`b'", cmd: '"a`b"' }],
    ['percent signs', '100%', { bash: "'100%'", powershell: "'100%'", cmd: '"100%"' }],
    [
      'typographic single quotes',
      'it\u2019s',
      { bash: "'it\u2019s'", powershell: "'it\u2019\u2019s'", cmd: '"it\u2019s"' },
    ],
    [
      'a trailing backslash',
      'C:\\dir\\',
      { bash: "'C:\\dir\\'", powershell: "'C:\\dir\\'", cmd: '"C:\\dir\\\\"' },
    ],
    [
      'backslashes before a quote',
      'a\\"b',
      { bash: "'a\\\"b'", powershell: "'a\\\"b'", cmd: '"a\\\\\\"b"' },
    ],
    ['an empty value', '', { bash: "''", powershell: "''", cmd: '""' }],
  ];

  it.each(cases)('quotes %s for every shell', (_label, value, expected) => {
    for (const shell of ALL_SHELLS) expect(shellQuote(value, shell)).toBe(expected[shell]);
  });
});

describe('buildDeployCommand', () => {
  it('builds the documented command for bash', () => {
    const result = buildDeployCommand({ ...valid, shell: 'bash' });
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.command).toBe(
      [
        'az cognitiveservices account deployment create \\',
        '  --name contoso-foundry \\',
        '  --resource-group rg-decision \\',
        '  --deployment-name Microsoft-Decision-1.1 \\',
        '  --model-name Microsoft-Decision-1.1 \\',
        '  --model-format Microsoft \\',
        '  --model-version 1 \\',
        '  --sku-name GlobalStandard \\',
        '  --sku-capacity 1',
      ].join('\n'),
    );
  });

  it.each([
    ['bash', '\\'],
    ['powershell', '`'],
    ['cmd', '^'],
  ] as const)(
    'ends every line but the last with the %s continuation character',
    (shell, marker) => {
      const lines = buildDeployCommand({ ...valid, shell }).command.split('\n');
      expect(lines).toHaveLength(9);
      for (const line of lines.slice(0, -1)) expect(line.endsWith(` ${marker}`)).toBe(true);
      expect(lines.at(-1)).toBe('  --sku-capacity 1');
    },
  );

  it('quotes values that are not plain words in the style of each shell', () => {
    const input = { ...valid, resourceGroup: 'rg decision', account: "o'brien" };
    expect(buildDeployCommand({ ...input, shell: 'bash' }).command).toContain(
      "  --name 'o'\\''brien' \\\n  --resource-group 'rg decision' \\",
    );
    expect(buildDeployCommand({ ...input, shell: 'powershell' }).command).toContain(
      "  --name 'o''brien' `\n  --resource-group 'rg decision' `",
    );
    expect(buildDeployCommand({ ...input, shell: 'cmd' }).command).toContain(
      '  --name "o\'brien" ^\n  --resource-group "rg decision" ^',
    );
  });

  it('trims values and passes the deployment type through', () => {
    const result = buildDeployCommand({
      ...valid,
      account: '  contoso-foundry ',
      sku: 'DataZoneStandard',
      shell: 'bash',
    });
    expect(result.ok).toBe(true);
    expect(result.command).toContain('--name contoso-foundry \\');
    expect(result.command).toContain('--sku-name DataZoneStandard \\');
  });

  it.each([
    ['1', '1'],
    [' 2 ', '2'],
    [3, '3'],
    ['010', '10'],
  ] as const)('accepts capacity %j as %s', (capacity, written) => {
    const result = buildDeployCommand({ ...valid, capacity, shell: 'bash' });
    expect(result.ok).toBe(true);
    expect(result.command.endsWith(`--sku-capacity ${written}`)).toBe(true);
  });

  it.each<string | number>([
    '',
    '0',
    '-1',
    '1.5',
    'abc',
    '1e3',
    '9007199254740993',
    0,
    2.5,
    Number.NaN,
  ])('flags capacity %j and keeps the command previewable', (capacity) => {
    const result = buildDeployCommand({ ...valid, capacity, shell: 'bash' });
    expect(result.ok).toBe(false);
    expect(issueFields(result)).toEqual(['capacity']);
    expect(issueMessage(result, 'capacity')).toMatch(/whole number of 1 or more/);
    expect(result.command.endsWith('--sku-capacity <CAPACITY>')).toBe(true);
  });

  it.each(['', '   ', '-leading', '.dot', 'has space', 'semi;colon', 'caf\u00e9', 'x'.repeat(129)])(
    'flags the deployment name %j',
    (deployment) => {
      const result = buildDeployCommand({ ...valid, deployment, shell: 'powershell' });
      expect(result.ok).toBe(false);
      expect(issueFields(result)).toEqual(['deployment']);
      expect(result.command).toContain('--deployment-name <DEPLOYMENT_NAME> `');
      expect(issueMessage(result, 'deployment')).toMatch(
        deployment.trim() === ''
          ? /^Enter a deployment name/
          : /letters, numbers, dots, hyphens or underscores/,
      );
    },
  );

  it.each(['a', 'decision_v2', 'Microsoft-Decision-1.1', 'x'.repeat(128)])(
    'accepts the deployment name %j',
    (deployment) => {
      expect(buildDeployCommand({ ...valid, deployment, shell: 'bash' }).ok).toBe(true);
    },
  );

  it('flags a deployment type that is not offered', () => {
    const result = buildDeployCommand({ ...valid, sku: 'Standard', shell: 'bash' });
    expect(issueFields(result)).toEqual(['sku']);
    expect(issueMessage(result, 'sku')).toBe('Choose Global Standard or Data Zone Standard.');
    expect(result.command).toContain('--sku-name <SKU> \\');
  });

  it('shows a bare placeholder for every empty value, in field order', () => {
    const result = buildDeployCommand({
      account: '',
      resourceGroup: ' ',
      deployment: '',
      sku: '',
      capacity: '',
      shell: 'bash',
    });
    expect(result.ok).toBe(false);
    expect(issueFields(result)).toEqual([
      'account',
      'resourceGroup',
      'deployment',
      'sku',
      'capacity',
    ]);
    expect(issueMessage(result, 'account')).toBe('Enter the Foundry resource name.');
    expect(issueMessage(result, 'resourceGroup')).toBe('Enter the resource group name.');
    for (const placeholder of [
      '<ACCOUNT>',
      '<RESOURCE_GROUP>',
      '<DEPLOYMENT_NAME>',
      '<SKU>',
      '<CAPACITY>',
    ]) {
      expect(result.command).toContain(` ${placeholder}`);
    }
  });

  it('refuses the characters cmd cannot quote and still quotes them elsewhere', () => {
    const input = { ...valid, resourceGroup: 'rg"50%' };

    const cmd = buildDeployCommand({ ...input, shell: 'cmd' });
    expect(cmd.ok).toBe(false);
    expect(issueFields(cmd)).toEqual(['resourceGroup']);
    expect(issueMessage(cmd, 'resourceGroup')).toBe(
      'The resource group name contains a " or % character, which cmd cannot quote safely. Remove it, or switch to bash or PowerShell.',
    );
    expect(cmd.command).toContain('--resource-group <RESOURCE_GROUP> ^');

    expect(buildDeployCommand({ ...input, shell: 'bash' }).command).toContain(
      "--resource-group 'rg\"50%' \\",
    );
    expect(buildDeployCommand({ ...input, shell: 'powershell' }).ok).toBe(true);
  });

  it.each(ALL_SHELLS)('refuses line breaks and control characters in %s', (shell) => {
    for (const account of ['a\nb', 'a\rb', 'a\u0000b', 'a\u001bb', 'a\u2028b']) {
      const result = buildDeployCommand({ ...valid, account, shell });
      expect(result.ok).toBe(false);
      expect(issueMessage(result, 'account')).toBe(
        'The resource name contains a line break or control character. Remove it.',
      );
      expect(result.command.split('\n')).toHaveLength(9);
      expect(result.command).toContain('--name <ACCOUNT>');
    }
  });

  it('returns the same output for the same input, whatever was built in between', () => {
    const first = buildDeployCommand({ ...valid, shell: 'powershell' });
    buildDeployCommand({ ...valid, account: 'other', capacity: '4', shell: 'cmd' });
    buildRoleCommand({
      role: 'deploy',
      assignee: 'x',
      account: 'a',
      resourceGroup: 'b',
      shell: 'bash',
    });
    expect(buildDeployCommand({ ...valid, shell: 'powershell' })).toEqual(first);
  });
});

describe('buildRoleCommand', () => {
  const base = {
    assignee: 'ana@contoso.com',
    account: 'contoso-foundry',
    resourceGroup: 'rg-decision',
  } as const;
  const show =
    'az cognitiveservices account show --name contoso-foundry --resource-group rg-decision --query id --output tsv';

  it('looks up the resource ID inline in bash', () => {
    const result = buildRoleCommand({ ...base, role: 'call', shell: 'bash' });
    expect(result.ok).toBe(true);
    expect(result.command).toBe(
      [
        'az role assignment create \\',
        '  --assignee ana@contoso.com \\',
        "  --role 'Cognitive Services User' \\",
        `  --scope "$(${show})"`,
      ].join('\n'),
    );
  });

  it('looks up the resource ID into a variable first in PowerShell', () => {
    const result = buildRoleCommand({ ...base, role: 'deploy', shell: 'powershell' });
    expect(result.ok).toBe(true);
    expect(result.command).toBe(
      [
        `$scope = ${show}`,
        'az role assignment create `',
        "  --assignee 'ana@contoso.com' `",
        "  --role 'Cognitive Services Contributor' `",
        '  --scope $scope',
      ].join('\n'),
    );
  });

  it('looks up the resource ID with a for loop in cmd', () => {
    const result = buildRoleCommand({ ...base, role: 'call', shell: 'cmd' });
    expect(result.ok).toBe(true);
    expect(result.command).toBe(
      [
        `for /f "delims=" %i in ('${show}') do set "SCOPE=%i"`,
        'az role assignment create ^',
        '  --assignee ana@contoso.com ^',
        '  --role "Cognitive Services User" ^',
        '  --scope "%SCOPE%"',
      ].join('\n'),
    );
  });

  it('uses an explicit scope as one quoted argument and then does not need the account or resource group', () => {
    const scope =
      '/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-decision/providers/Microsoft.CognitiveServices/accounts/contoso-foundry';
    const quoted = { bash: `'${scope}'`, powershell: `'${scope}'`, cmd: `"${scope}"` };
    for (const shell of ALL_SHELLS) {
      const result = buildRoleCommand({
        role: 'call',
        assignee: 'ana@contoso.com',
        account: '',
        resourceGroup: '',
        scope,
        shell,
      });
      expect(result.ok).toBe(true);
      expect(result.command).not.toContain('account show');
      expect(result.command.split('\n')).toHaveLength(4);
      expect(result.command.endsWith(`--scope ${quoted[shell]}`)).toBe(true);
    }
  });

  it('shows placeholders and names what is missing', () => {
    const result = buildRoleCommand({
      role: 'call',
      assignee: ' ',
      account: '',
      resourceGroup: '',
      shell: 'bash',
    });
    expect(result.ok).toBe(false);
    expect(issueFields(result)).toEqual(['assignee', 'account', 'resourceGroup']);
    expect(issueMessage(result, 'assignee')).toBe(
      'Enter who gets the role: a user sign-in name, an object ID or a service principal name.',
    );
    expect(result.command).toContain('--assignee <ASSIGNEE>');
    expect(result.command).toContain('--name <ACCOUNT> --resource-group <RESOURCE_GROUP>');
  });

  it("flags a single quote in the names only for cmd, where it would end the lookup's quoted command", () => {
    const input = { ...base, account: "o'brien", role: 'call' } as const;
    const cmd = buildRoleCommand({ ...input, shell: 'cmd' });
    expect(cmd.ok).toBe(false);
    expect(issueFields(cmd)).toEqual(['account']);
    expect(issueMessage(cmd, 'account')).toMatch(/^The resource name contains a ' character/);
    expect(buildRoleCommand({ ...input, shell: 'bash' }).ok).toBe(true);
    expect(buildRoleCommand({ ...input, shell: 'powershell' }).ok).toBe(true);
  });
});

describe('buildEndpointCommand', () => {
  it('prints the endpoint of the resource', () => {
    const result = buildEndpointCommand({
      account: 'contoso-foundry',
      resourceGroup: 'rg-decision',
      shell: 'cmd',
    });
    expect(result.ok).toBe(true);
    expect(result.command).toBe(
      [
        'az cognitiveservices account show ^',
        '  --name contoso-foundry ^',
        '  --resource-group rg-decision ^',
        '  --query properties.endpoint ^',
        '  --output tsv',
      ].join('\n'),
    );
  });

  it('keeps the command previewable while values are missing', () => {
    const result = buildEndpointCommand({ account: '', resourceGroup: '', shell: 'powershell' });
    expect(result.ok).toBe(false);
    expect(issueFields(result)).toEqual(['account', 'resourceGroup']);
    expect(result.command).toContain('--name <ACCOUNT> `');
    expect(result.command).toContain('--resource-group <RESOURCE_GROUP> `');
  });
});

describe('buildLoginCommand', () => {
  it('signs in without a tenant by default', () => {
    expect(buildLoginCommand()).toEqual({ ok: true, command: 'az login', issues: [] });
    expect(buildLoginCommand({ tenantId: '  ' }).command).toBe('az login');
  });

  it.each(['11111111-2222-3333-4444-555555555555', 'contoso.onmicrosoft.com'])(
    'adds the tenant %s',
    (tenantId) => {
      expect(buildLoginCommand({ tenantId })).toEqual({
        ok: true,
        command: `az login --tenant ${tenantId}`,
        issues: [],
      });
    },
  );

  it('flags a tenant that is neither a GUID nor a domain and does not put it in the command', () => {
    const result = buildLoginCommand({ tenantId: 'contoso; rm -rf ~' });
    expect(result.ok).toBe(false);
    expect(result.command).toBe('az login --tenant <TENANT_ID>');
    expect(issueFields(result)).toEqual(['tenantId']);
    expect(issueMessage(result, 'tenantId')).toMatch(/GUID/);
  });
});

describe('buildTestCommand', () => {
  const input = {
    endpoint: 'https://contoso.services.ai.azure.com',
    deployment: 'decision',
  } as const;
  const url = 'https://contoso.services.ai.azure.com/providers/microsoft/v1/systemone';

  function sentBody(
    command: string,
    shell: Shell,
  ): { model: string; questions: { needs_review: Record<string, unknown> } } {
    const pattern = {
      bash: /--data '(.*)'$/m,
      powershell: /^\$body = '(.*)'$/m,
      cmd: /--data "(.*)"$/m,
    }[shell];
    const raw = pattern.exec(command)?.[1] ?? '';
    return JSON.parse(shell === 'cmd' ? raw.replaceAll('\\"', '"') : raw);
  }

  it.each(ALL_SHELLS)(
    'sends a noul question for the deployment with an Entra token in %s',
    (shell) => {
      const result = buildTestCommand({ ...input, shell });
      expect(result.ok).toBe(true);
      expect(result.issues).toEqual([]);
      expect(result.command).toContain(url);
      expect(result.command).toContain(
        'az account get-access-token --resource https://cognitiveservices.azure.com --query accessToken --output tsv',
      );
      expect(result.command).toMatch(/Authorization/);

      const body = sentBody(result.command, shell);
      expect(body.model).toBe('decision');
      expect(body.questions.needs_review).toMatchObject({
        type: 'noul',
        instructions: expect.any(String),
        criteria: { true: expect.any(String), false: expect.any(String) },
      });
    },
  );

  it('uses the question key the lab server is configured with', () => {
    const body = sentBody(
      buildTestCommand({ ...input, shell: 'bash', questionKey: 'question' }).command,
      'bash',
    );
    expect(body.questions.needs_review).toHaveProperty('question');
    expect(body.questions.needs_review).not.toHaveProperty('instructions');
  });

  it('keeps the cmd request body free of characters cmd would read as operators', () => {
    const lastLine =
      buildTestCommand({ ...input, shell: 'cmd' })
        .command.split('\n')
        .at(-1) ?? '';
    expect(lastLine.startsWith('  --data "')).toBe(true);
    expect(lastLine).not.toMatch(/[&|<>^%']/);
  });

  it('ends each line but the last with the shell continuation character', () => {
    const bash = buildTestCommand({ ...input, shell: 'bash' }).command.split('\n');
    expect(bash[0]).toMatch(/^TOKEN=\$\(az account get-access-token/);
    expect(bash[1]).toBe('curl --silent --show-error --include \\');
    const ps = buildTestCommand({ ...input, shell: 'powershell' }).command.split('\n');
    expect(ps[2]).toBe('Invoke-RestMethod -Method Post `');
    const cmd = buildTestCommand({ ...input, shell: 'cmd' }).command.split('\n');
    expect(cmd[1]).toBe('curl --silent --show-error --include ^');
  });

  it('reduces a project endpoint to the resource root', () => {
    const result = buildTestCommand({
      ...input,
      endpoint: 'https://contoso.services.ai.azure.com/api/projects/demo',
      shell: 'bash',
    });
    expect(result.ok).toBe(true);
    expect(result.command).toContain(`--url ${url} \\`);
  });

  it('names the problem and shows a placeholder while the endpoint or deployment is not valid', () => {
    const result = buildTestCommand({
      endpoint: 'https://example.com',
      deployment: '',
      shell: 'bash',
    });
    expect(result.ok).toBe(false);
    expect(issueFields(result)).toEqual(['endpoint', 'deployment']);
    expect(issueMessage(result, 'endpoint')).not.toBe('');
    expect(result.command).toContain(
      '--url https://<RESOURCE>.services.ai.azure.com/providers/microsoft/v1/systemone',
    );
    expect(sentBody(result.command, 'bash').model).toBe('<DEPLOYMENT_NAME>');

    expect(
      issueMessage(
        buildTestCommand({ endpoint: '', deployment: 'decision', shell: 'bash' }),
        'endpoint',
      ),
    ).toMatch(/endpoint is empty/i);
  });
});

describe('detectShell', () => {
  it('suggests PowerShell on Windows and bash elsewhere', () => {
    expect(detectShell('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36')).toBe(
      'powershell',
    );
    expect(
      detectShell('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'),
    ).toBe('bash');
    expect(detectShell('')).toBe('bash');
  });
});
