import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  DECISION_API_PATH,
  ENTRA_SCOPE,
  toWireBody,
  type DecisionRequest,
  type WireOptions,
} from '@shared/index';
import {
  API_KEY_ENV_VAR,
  DEPLOYMENT_PLACEHOLDER,
  ENDPOINT_PLACEHOLDER,
  IMAGE_DATA_PLACEHOLDER,
  SNIPPET_LANGUAGES,
  generateSnippet,
  snippetFileName,
  snippetNote,
  snippetPrerequisites,
  type SnippetAuth,
  type SnippetLanguage,
  type SnippetOptions,
} from '../../../shared/snippets';
import {
  bashSingleQuoted,
  csharpRawString,
  escapeNonAscii,
  powershellSingleQuoted,
  stringLiteral,
  toPythonLiteral,
  toTypeScriptLiteral,
} from '../../../shared/snippets/literals';
import { makePng, toBase64 } from '../../helpers/images';

const LANGUAGES: SnippetLanguage[] = SNIPPET_LANGUAGES.map((entry) => entry.id);
const AUTHS: SnippetAuth[] = ['entra', 'apiKey'];
const ENDPOINT = 'https://contoso.services.ai.azure.com';
const DEPLOYMENT = 'decision-dev';
const URL = `${ENDPOINT}/providers/microsoft/v1/systemone`;

const plain: DecisionRequest = {
  state: 'Parcel 7 left the depot at 02:14 and was rerouted twice.',
  questions: {
    risky: {
      type: 'noul',
      instructions: 'Is the parcel at risk?',
      criteria: { true: 'Rerouted twice', false: 'Normal route' },
    },
    lane: {
      type: 'choice',
      instructions: 'Which lane?',
      criteria: { fast: 'Low risk', manual: 'Needs review', cannot_tell: null },
    },
    severity: { type: 'score', criteria: ['Low', 'Medium', 'High'] },
  },
};

const structured: DecisionRequest = {
  state: {
    parcel: { id: 7, weight_kg: 12.5, fragile: false, notes: null, stops: ['Leeds', 'Hull'] },
    events: [],
    meta: {},
  },
  questions: { risky: { type: 'noul' } },
};

const HOSTILE_TEXT = [
  'Quotes: "double" \'single\' `backtick` and curly \u2018quote\u2019.',
  'Backslashes: C:\\temp\\new, and \\n is not a newline, nor is \\u0041.',
  'Shell: $HOME ${HOME} $(whoami) `date` %PATH% $env:USERPROFILE !history',
  'Here-string end:\n\'@\nHeredoc end:\nJSON\nRaw string end:\n"""\n""""\n\'\'\' \'\'',
  'Unicode: caf\u00e9, \u65e5\u672c\u8a9e, emoji \u{1F600}, family \u{1F469}\u200D\u{1F469}\u200D\u{1F467}.',
  'Controls: tab\there, NUL \u0000, bell \u0007, DEL \u007f, NEL \u0085, LS \u2028, PS \u2029, RLO \u202e, LRI \u2066.',
  'Lone surrogates: \ud800 and \udc00.',
  'Templates: {0} {{x}} {x!r} %s %(a)s ${x} #{x} <% x %> </script> <!-- --> /* c */ // c',
  'Line endings: a\r\nb\rc\nd',
].join('\n');

const hostile: DecisionRequest = {
  state: `${HOSTILE_TEXT}\n${'A long line of state text, with "quotes" and $dollars. '.repeat(1000)}`,
  questions: {
    'q"1': {
      type: 'noul',
      instructions: HOSTILE_TEXT,
      criteria: { true: "it's $true", false: 'back\\slash `tick`' },
    },
    'it\'s a "lane"': {
      type: 'choice',
      instructions: HOSTILE_TEXT,
      criteria: { 'it\'s "quoted"': '$var', 'a\\b': HOSTILE_TEXT, '\u{1F600}': null },
    },
    score: { type: 'score', criteria: ['Low $', 'Mid `x`', 'High "!"', "'@"] },
  },
};

const FIXTURES: [string, DecisionRequest][] = [
  ['a noul, choice and score request', plain],
  ['a structured state', structured],
  ['hostile text', hostile],
];

const wireBody = (
  request: DecisionRequest,
  wire?: Partial<WireOptions>,
  deployment = DEPLOYMENT,
): unknown => JSON.parse(JSON.stringify(toWireBody(request, deployment, wire)));

function snippetFor(
  request: DecisionRequest,
  language: SnippetLanguage,
  auth: SnippetAuth = 'entra',
  extra: Partial<SnippetOptions> = {},
): string {
  return generateSnippet(request, {
    language,
    auth,
    endpoint: ENDPOINT,
    deployment: DEPLOYMENT,
    ...extra,
  });
}

function between(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  expect(from, `"${start}" is missing`).toBeGreaterThanOrEqual(0);
  const to = text.indexOf(end, from + start.length);
  expect(to, `"${end}" is missing`).toBeGreaterThan(from);
  return text.slice(from + start.length, to);
}

/** From the line starting with `prefix` to the first later line equal to `closer`. */
function literalOf(snippet: string, prefix: string, closer: string): string {
  const lines = snippet.split('\n');
  const first = lines.findIndex((line) => line.startsWith(prefix));
  const last = lines.findIndex((line, index) => index > first && line === closer);
  expect(first, `"${prefix}" is missing`).toBeGreaterThanOrEqual(0);
  expect(last, `"${closer}" is missing`).toBeGreaterThan(first);
  return [(lines[first] ?? '').slice(prefix.length), ...lines.slice(first + 1, last + 1)].join(
    '\n',
  );
}

/** A Python dict literal as JSON: strings are copied as they are, then the three constants and trailing commas change. */
function pythonLiteralToJson(literal: string): string {
  return literal.replace(
    /"(?:[^"\\]|\\.)*"|\bNone\b|\bTrue\b|\bFalse\b|,(?=\s*[\]}])/g,
    (token) => {
      switch (token) {
        case 'None':
          return 'null';
        case 'True':
          return 'true';
        case 'False':
          return 'false';
        default:
          return token.startsWith('"') ? token : '';
      }
    },
  );
}

/** Reads the request body back out of a snippet, the way the language itself would read it. */
function embeddedBody(language: SnippetLanguage, snippet: string): unknown {
  switch (language) {
    case 'curl':
      return JSON.parse(between(snippet, "<<'JSON'\n", '\nJSON\n'));
    case 'powershell':
      return JSON.parse(between(snippet, "$body = @'\n", "\n'@\n"));
    case 'csharp': {
      const match = /^var body = ("{3,})\n([\s\S]*?)\n\1;$/m.exec(snippet);
      expect(match, 'no C# raw string literal').not.toBeNull();
      return JSON.parse(match?.[2] ?? '');
    }
    case 'python':
      return JSON.parse(pythonLiteralToJson(literalOf(snippet, 'body = ', '}')));
    case 'typescript': {
      const literal = literalOf(snippet, 'const body = ', '};').replace(/;$/, '');
      return JSON.parse(JSON.stringify(runInNewContext(`(${literal})`)));
    }
  }
}

function syntaxErrors(source: string): string[] {
  const { diagnostics } = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return (diagnostics ?? []).map((diagnostic) =>
    ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
  );
}

/** Reads the URL back out of a snippet, the way the language itself would read the string literal. */
function urlOf(language: SnippetLanguage, snippet: string): string {
  const rest = (prefix: string): string => {
    const line = snippet.split('\n').find((candidate) => candidate.startsWith(prefix));
    expect(line, `"${prefix}" is missing`).toBeDefined();
    return (line ?? '').slice(prefix.length);
  };
  switch (language) {
    case 'curl':
      return rest("URL='").slice(0, -1).replaceAll("'\\''", "'");
    case 'powershell':
      return rest("$url = '")
        .slice(0, -1)
        .replace(/(['\u2018\u2019\u201a\u201b])\1/g, '$1');
    case 'python':
      return JSON.parse(rest('url = ')) as string;
    case 'typescript':
      return JSON.parse(rest('const url = ').replace(/;$/, '')) as string;
    case 'csharp':
      return JSON.parse(rest('var url = ').replace(/;$/, '')) as string;
  }
}

describe('the request inside each snippet', () => {
  describe.each(LANGUAGES)('%s', (language) => {
    it.each(FIXTURES)('is exactly what the lab sends for %s', (_name, request) => {
      for (const auth of AUTHS) {
        expect(embeddedBody(language, snippetFor(request, language, auth))).toEqual(
          wireBody(request),
        );
      }
    });

    it('goes to the endpoint with slashes trimmed, plus the Decision API path', () => {
      const snippet = snippetFor(plain, language, 'entra', { endpoint: `  ${ENDPOINT}///  ` });
      expect(snippet).toContain(URL);
      expect(snippet).not.toContain(`${ENDPOINT}//`);
    });

    it('uses placeholders when the endpoint and deployment are missing or blank', () => {
      for (const missing of [null, undefined, '   ']) {
        const snippet = generateSnippet(plain, {
          language,
          auth: 'entra',
          endpoint: missing,
          deployment: missing,
        });
        expect(snippet).toContain(`${ENDPOINT_PLACEHOLDER}/providers/microsoft/v1/systemone`);
        expect(embeddedBody(language, snippet)).toEqual(
          wireBody(plain, undefined, DEPLOYMENT_PLACEHOLDER),
        );
      }
    });

    it('sends the definition under the question key when asked to, and ignores options set to undefined', () => {
      const asQuestion = snippetFor(plain, language, 'entra', {
        wire: { questionKey: 'question' },
      });
      expect(embeddedBody(language, asQuestion)).toEqual(
        wireBody(plain, { questionKey: 'question' }),
      );
      expect(asQuestion).not.toContain('instructions');

      const defaults = snippetFor(plain, language, 'entra', {
        wire: { questionKey: undefined, pruneUnusedAssets: undefined },
      });
      expect(defaults).toBe(snippetFor(plain, language));
    });

    it('is the same text every time', () => {
      for (const auth of AUTHS) {
        expect(snippetFor(hostile, language, auth)).toBe(snippetFor(hostile, language, auth));
      }
    });

    it('starts with a one-line comment that names the file and how to run it', () => {
      const [first] = snippetFor(plain, language).split('\n');
      expect(first).toMatch(/^(#|\/\/) Calls Microsoft-Decision-1\.1 /);
      expect(first).toContain(snippetFileName(language));
    });

    it('signs in with Entra by default and asks for a token for the Cognitive Services scope', () => {
      const snippet = snippetFor(plain, language, 'entra');
      const needle =
        language === 'curl' || language === 'powershell'
          ? ENTRA_SCOPE.replace('/.default', '')
          : ENTRA_SCOPE;
      expect(snippet).toContain(needle);
      expect(snippet).not.toContain(API_KEY_ENV_VAR);
      expect(snippet).not.toContain('api-key');
    });

    it('reads an API key from DECISION_API_KEY and never embeds one', () => {
      const withSecret = {
        language,
        auth: 'apiKey',
        endpoint: ENDPOINT,
        deployment: DEPLOYMENT,
        apiKey: 'sk-live-SECRET',
      };
      const snippet = generateSnippet(plain, withSecret as SnippetOptions);
      expect(snippet).toContain(API_KEY_ENV_VAR);
      expect(snippet).not.toContain('sk-live-SECRET');
      expect(snippet).not.toMatch(
        /Bearer|az account|Azure\.Identity|@azure\/identity|azure\.identity|DefaultAzureCredential/,
      );
    });
  });
});

describe('images', () => {
  const photo = {
    type: 'image' as const,
    format: 'png' as const,
    data_base64: toBase64(makePng(300, 300)),
  };
  const tiny = { type: 'image' as const, format: 'png' as const, data_base64: 'iVBORw0KGgo=' };
  const withImages: DecisionRequest = {
    state: 'Damage photo: image:photo and the label image:tiny',
    questions: { damaged: { type: 'noul', instructions: 'Is the parcel damaged?' } },
    assets: { photo, tiny },
  };
  const comment = (language: SnippetLanguage): string =>
    `${language === 'typescript' || language === 'csharp' ? '//' : '#'} Replace each ${IMAGE_DATA_PLACEHOLDER} with the base64 of the matching image.`;
  const anchors: Record<SnippetLanguage, string> = {
    curl: 'curl -sS',
    powershell: "$body = @'",
    python: 'body = {',
    typescript: 'const body = {',
    csharp: 'var body = """',
  };

  it('has real image data to shorten', () => {
    expect(photo.data_base64.length).toBeGreaterThan(120);
  });

  it.each(LANGUAGES)(
    '%s: replaces long image data with a placeholder and says so right above the request',
    (language) => {
      const before = structuredClone(withImages);
      const snippet = snippetFor(withImages, language);

      expect(snippet).not.toContain(photo.data_base64);
      expect(snippet).toContain(tiny.data_base64);
      const lines = snippet.split('\n');
      expect(lines[lines.findIndex((line) => line.startsWith(anchors[language])) - 1]).toBe(
        comment(language),
      );
      expect(lines.filter((line) => line.includes('Replace each'))).toHaveLength(1);

      const expected = wireBody(withImages) as { assets: Record<string, typeof photo> };
      expected.assets.photo = { ...photo, data_base64: IMAGE_DATA_PLACEHOLDER };
      expect(embeddedBody(language, snippet)).toEqual(expected);
      expect(withImages).toEqual(before);
    },
  );

  it.each(LANGUAGES)('%s: keeps short image data and adds no comment', (language) => {
    const request: DecisionRequest = { ...withImages, assets: { tiny } };
    const snippet = snippetFor(request, language);
    expect(snippet).toContain(tiny.data_base64);
    expect(snippet).not.toContain('Replace each');
    expect(embeddedBody(language, snippet)).toEqual(wireBody(request));
  });
});

describe('hostile text', () => {
  it.each(LANGUAGES)(
    '%s: leaves no raw control, line separator or bidirectional character in the code',
    (language) => {
      for (const auth of AUTHS) {
        const snippet = snippetFor(hostile, language, auth);
        expect(snippet).not.toMatch(
          /[\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/,
        );
        expect([...snippet].filter((char) => char.charCodeAt(0) < 32 && char !== '\n')).toEqual([]);
      }
    },
  );

  it.each(LANGUAGES)(
    '%s: keeps an endpoint and a deployment name full of quotes inside their literals',
    (language) => {
      const endpoint =
        'https://it\'s \u2019odd\u2019 "x" $HOME `tick` \\ %PATH%.services.ai.azure.com';
      const deployment = 'dep"loy\'s $x';
      const snippet = snippetFor(plain, language, 'entra', {
        endpoint: `${endpoint}/`,
        deployment,
      });
      expect(urlOf(language, snippet)).toBe(`${endpoint}${DECISION_API_PATH}`);
      expect(embeddedBody(language, snippet)).toEqual(wireBody(plain, undefined, deployment));
    },
  );

  it('ends the curl heredoc once, on its own line', () => {
    const snippet = snippetFor(hostile, 'curl');
    expect(snippet.split('\n').filter((line) => line === 'JSON')).toHaveLength(1);
  });

  it('ends the PowerShell here-string once, writes only ASCII, and says why', () => {
    const snippet = snippetFor(hostile, 'powershell');
    expect(snippet.split('\n').filter((line) => line.startsWith("'@"))).toHaveLength(1);
    expect([...snippet].every((char) => char.charCodeAt(0) < 128)).toBe(true);
    expect(snippet).toContain('# Characters outside ASCII are written as \\uXXXX escapes');
    expect(snippetFor(plain, 'powershell')).not.toContain('outside ASCII');
  });

  it('opens and closes the C# raw string once, and lengthens its delimiter past any run of quotes', () => {
    const lines = snippetFor(hostile, 'csharp').split('\n');
    expect(lines.filter((line) => line === 'var body = """')).toHaveLength(1);
    expect(lines.filter((line) => line === '""";')).toHaveLength(1);
    expect(csharpRawString('x """ y')).toBe('""""\nx """ y\n""""');
  });

  it.each(['entra', 'apiKey'] as const)('typescript (%s): is valid syntax', (auth) => {
    for (const request of [plain, structured, hostile]) {
      expect(syntaxErrors(snippetFor(request, 'typescript', auth))).toEqual([]);
    }
  });
});

describe('the TypeScript snippet, run against a stand-in for fetch', () => {
  const answers = { risky: { type: 'noul', probability: 0.82 } };
  const reply = { model: DEPLOYMENT, answers, usage: { total_tokens: 12 } };

  interface Call {
    url: string;
    init: { method: string; headers: Record<string, string>; body: string };
  }
  interface FakeResponse {
    ok: boolean;
    status: number;
    body: string;
  }

  async function run(auth: SnippetAuth, env: Record<string, string>, response: FakeResponse) {
    const js = ts.transpileModule(snippetFor(plain, 'typescript', auth), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;

    const calls: Call[] = [];
    const logs: string[] = [];
    const errors: unknown[] = [];
    const scopes: string[] = [];
    const process = { env, exitCode: undefined as number | undefined };
    const fakeFetch = async (url: string, init: Call['init']) => {
      calls.push({ url, init });
      return { ok: response.ok, status: response.status, text: async () => response.body };
    };
    const fakeRequire = (id: string) => {
      if (id !== '@azure/identity') throw new Error(`unexpected require of ${id}`);
      return {
        DefaultAzureCredential: class {
          async getToken(scope: string) {
            scopes.push(scope);
            return { token: 'entra-token' };
          }
        },
      };
    };
    const fakeConsole = {
      log: (message: string) => logs.push(message),
      error: (error: unknown) => errors.push(error),
    };

    new Function('exports', 'require', 'fetch', 'process', 'console', js)(
      {},
      fakeRequire,
      fakeFetch,
      process,
      fakeConsole,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { calls, logs, errors, scopes, exitCode: process.exitCode };
  }

  it('sends the wire body with the API key header, then prints each answer and the usage', async () => {
    const result = await run(
      'apiKey',
      { [API_KEY_ENV_VAR]: 'test-key' },
      { ok: true, status: 200, body: JSON.stringify(reply) },
    );
    expect(result.calls).toHaveLength(1);
    const [call] = result.calls;
    expect(call?.url).toBe(URL);
    expect(call?.init.method).toBe('POST');
    expect(call?.init.headers).toEqual({
      'api-key': 'test-key',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(call?.init.body ?? '')).toEqual(wireBody(plain));
    expect(result.logs).toEqual([
      'risky: {"type":"noul","probability":0.82}',
      'usage: {"total_tokens":12}',
    ]);
    expect(result.exitCode).toBeUndefined();
  });

  it('sends a bearer token from Entra instead', async () => {
    const result = await run('entra', {}, { ok: true, status: 200, body: JSON.stringify(reply) });
    expect(result.scopes).toEqual([ENTRA_SCOPE]);
    expect(result.calls[0]?.init.headers).toEqual({
      Authorization: 'Bearer entra-token',
      'Content-Type': 'application/json',
    });
    expect(result.logs).toHaveLength(2);
  });

  it('fails loudly with the status and the body when the service says no', async () => {
    const result = await run(
      'apiKey',
      { [API_KEY_ENV_VAR]: 'test-key' },
      { ok: false, status: 429, body: '{"error":"slow down"}' },
    );
    expect(result.errors).toHaveLength(1);
    expect(String(result.errors[0])).toContain('HTTP 429: {"error":"slow down"}');
    expect(result.logs).toEqual([]);
    expect(result.exitCode).toBe(1);
  });

  it('names the variable to set when the API key is missing, without calling the service', async () => {
    const result = await run('apiKey', {}, { ok: true, status: 200, body: JSON.stringify(reply) });
    expect(String(result.errors[0])).toContain(API_KEY_ENV_VAR);
    expect(result.calls).toEqual([]);
    expect(result.exitCode).toBe(1);
  });
});

describe('golden output', () => {
  const noul: DecisionRequest = {
    state: 'Parcel 7 was rerouted twice.',
    questions: { risky: { type: 'noul', instructions: 'Is the parcel at risk?' } },
  };

  it('curl with Entra', () => {
    expect(snippetFor(noul, 'curl', 'entra', { endpoint: `${ENDPOINT}/` })).toBe(
      [
        '# Calls Microsoft-Decision-1.1 with the request below. Save as decide.sh and run: bash decide.sh',
        'set -euo pipefail',
        '',
        `URL='${URL}'`,
        'TOKEN="$(az account get-access-token --resource https://cognitiveservices.azure.com --query accessToken -o tsv)"',
        '',
        'curl -sS --fail-with-body "$URL" \\',
        '  -H "Authorization: Bearer $TOKEN" \\',
        "  -H 'Content-Type: application/json' \\",
        "  --data-binary @- <<'JSON'",
        '{',
        '  "model": "decision-dev",',
        '  "state": "Parcel 7 was rerouted twice.",',
        '  "questions": {',
        '    "risky": {',
        '      "type": "noul",',
        '      "instructions": "Is the parcel at risk?"',
        '    }',
        '  }',
        '}',
        'JSON',
        'echo',
        '',
      ].join('\n'),
    );
  });

  it('Python with an API key', () => {
    expect(snippetFor(noul, 'python', 'apiKey')).toBe(
      [
        '# Calls Microsoft-Decision-1.1 with the request below. Save as decide.py and run: python decide.py',
        'import json',
        'import os',
        '',
        'import requests',
        '',
        `url = "${URL}"`,
        'api_key = os.environ["DECISION_API_KEY"]',
        '',
        'body = {',
        '    "model": "decision-dev",',
        '    "state": "Parcel 7 was rerouted twice.",',
        '    "questions": {',
        '        "risky": {',
        '            "type": "noul",',
        '            "instructions": "Is the parcel at risk?",',
        '        },',
        '    },',
        '}',
        '',
        'response = requests.post(',
        '    url,',
        '    headers={"api-key": api_key},',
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
        '',
      ].join('\n'),
    );
  });
});

describe('literal emitters', () => {
  it('writes Python values, keeps key order, indents by four and leaves a trailing comma', () => {
    expect(toPythonLiteral({ b: null, a: [true, false, 1.5, 'x\n"y"'], empty: {}, none: [] })).toBe(
      [
        '{',
        '    "b": None,',
        '    "a": [',
        '        True,',
        '        False,',
        '        1.5,',
        '        "x\\n\\"y\\"",',
        '    ],',
        '    "empty": {},',
        '    "none": [],',
        '}',
      ].join('\n'),
    );
  });

  it('writes a TypeScript literal with bare keys where it can, and makes __proto__ an ordinary key', () => {
    const literal = toTypeScriptLiteral({
      type: 'noul',
      'two words': 1,
      'a-b': null,
      ok: true,
      ['__proto__']: [false],
    });
    expect(literal).toBe(
      [
        '{',
        '  type: "noul",',
        '  "two words": 1,',
        '  "a-b": null,',
        '  ok: true,',
        '  ["__proto__"]: [',
        '    false,',
        '  ],',
        '}',
      ].join('\n'),
    );
    expect(Object.keys(runInNewContext(`(${literal})`) as object)).toContain('__proto__');
  });

  it('keeps string literals valid in Python, JavaScript and C#', () => {
    expect(stringLiteral('say "hi"\\ \u2028 \u202e \u00e9')).toBe(
      '"say \\"hi\\"\\\\ \\u2028 \\u202e \u00e9"',
    );
  });

  it('writes pure ASCII for PowerShell, one escape per UTF-16 unit', () => {
    expect(escapeNonAscii('caf\u00e9 \u{1F600}')).toBe('caf\\u00e9 \\ud83d\\ude00');
  });

  it('quotes a bash word and a PowerShell string so nothing inside is expanded', () => {
    expect(bashSingleQuoted("it's $HOME")).toBe(`'it'\\''s $HOME'`);
    expect(powershellSingleQuoted("it's \u2019 $x")).toBe("'it''s \u2019\u2019 $x'");
  });
});

describe('prerequisites and note', () => {
  it.each(LANGUAGES)(
    '%s: lists az login for Entra, and the environment variable for an API key',
    (language) => {
      const entra = snippetPrerequisites(language, 'entra');
      const apiKey = snippetPrerequisites(language, 'apiKey');
      expect(entra.some((line) => line.includes('az login'))).toBe(true);
      expect(entra.join('\n')).not.toContain(API_KEY_ENV_VAR);
      expect(apiKey.some((line) => line.includes(API_KEY_ENV_VAR))).toBe(true);
      expect(apiKey.join('\n')).not.toContain('az login');
    },
  );

  it('names the placeholders still to replace, and how the snippet signs in', () => {
    expect(snippetNote('apiKey', {})).toBe(
      'This snippet sends the same request as the editor; replace the endpoint and deployment name placeholders with your own. ' +
        'The API key is read from DECISION_API_KEY and never embedded.',
    );
    expect(snippetNote('entra', { endpoint: ENDPOINT, deployment: ' ' })).toContain(
      'replace the deployment name placeholder',
    );
    expect(snippetNote('entra', { endpoint: `${ENDPOINT}`, deployment: DEPLOYMENT })).toBe(
      'This snippet sends the same request as the editor, to your endpoint and deployment. ' +
        'No secret is embedded: the token comes from your Microsoft Entra sign-in.',
    );
  });
});
