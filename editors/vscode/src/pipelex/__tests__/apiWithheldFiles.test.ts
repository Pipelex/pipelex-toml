import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import * as fs from 'fs';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

// What of a method's tree stays on the machine, checked on what leaves it: the
// backend is the one the factory builds, on the REAL `@pipelex/sdk` client, against
// a local HTTP server that records each request. The screening is the SDK's, so a
// mocked client could show neither that a file was left out nor that it was named.

const mockState = vi.hoisted(() => ({
    baseUrl: '',
    showWarningMessage: vi.fn(async (..._args: any[]): Promise<string | undefined> => undefined),
}));

vi.mock('vscode', () => ({
    workspace: {
        getConfiguration: vi.fn(() => ({
            get: (key: string, fallback: unknown) => (key === 'api.baseUrl' ? mockState.baseUrl : fallback),
        })),
    },
    window: { showWarningMessage: mockState.showWarningMessage },
}));

import { BackendFactory } from '../validation/backendFactory';
import { BackendError } from '../validation/backend';

/** A key's shape, built here so that no scanner reads this file as holding one. */
const FAKE_KEY = `sk-ant-${'x'.repeat(24)}`;

// ---------- The server ----------
/** The bodies of the `POST /v1/validate` requests received, in order. */
const validateBodies: string[] = [];
let validateAnswer: { status: number; body: unknown };

const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
        const isValidate = request.method === 'POST' && request.url === '/v1/validate';
        if (isValidate) validateBodies.push(body);
        const answer = isValidate
            ? validateAnswer
            : { status: 200, body: { protocol_version: '1', implementation: 'pipelex-api', implementation_version: '0.143.0' } };
        response.writeHead(answer.status, { 'Content-Type': answer.status < 300 ? 'application/json' : 'application/problem+json' });
        response.end(JSON.stringify(answer.body));
    });
});

// ---------- Method trees on disk ----------
const tempDirs: string[] = [];

function writeFiles(dir: string, files: Record<string, string>): void {
    for (const [treePath, content] of Object.entries(files)) {
        const target = path.join(dir, ...treePath.split('/'));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
    }
}

function writeTree(files: Record<string, string>): string {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pipelex-withheld-')));
    tempDirs.push(dir);
    writeFiles(dir, files);
    return dir;
}

beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    mockState.baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
    for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
});

/** The extension's one factory, as every save and the method graph panel share it. */
function makeSession() {
    const output = { appendLine: vi.fn(), show: vi.fn() };
    const factory = new BackendFactory({ secrets: { get: async () => 'test-token' } } as any, output as any);
    const validate = (savedPath: string) => {
        const uri = { fsPath: savedPath, toString: () => `file://${savedPath}` } as any;
        return factory.getBackend(uri).analyze(
            { primaryUri: uri, savedUri: uri, timeout: 30000 },
            { withGraph: false },
            new AbortController().signal,
        );
    };
    return { output, validate, log: () => output.appendLine.mock.calls.map(([line]) => line).join('\n') };
}

function toasts(): string[] {
    return mockState.showWarningMessage.mock.calls.map(([message]) => message);
}

/** Everything the user could have been shown or left with. */
function everythingSaid(session: ReturnType<typeof makeSession>): string {
    return `${toasts().join('\n')}\n${session.log()}`;
}

describe('ApiValidationBackend — files that look like secrets', () => {
    beforeEach(() => {
        validateBodies.length = 0;
        validateAnswer = { status: 200, body: { is_valid: true } };
        mockState.showWarningMessage.mockClear();
    });

    it('does not send a file that looks like a secret, and tells the user its name', async () => {
        const dir = writeTree({
            'a.mthds': 'domain="d"',
            'credentials.json': '{"password": "hunter2"}',
            'funcs/client.py': `KEY = "${FAKE_KEY}"`,
            'templates/letter.html': '<p>letter</p>',
        });
        const session = makeSession();
        const analysis = await session.validate(path.join(dir, 'a.mthds'));
        expect(analysis.validation.ok).toBe(true);

        // What left the machine: the method without the two files, by name or by content.
        expect(validateBodies).toHaveLength(1);
        expect(validateBodies[0]).toContain('a.mthds');
        expect(validateBodies[0]).toContain('letter.html');
        for (const secret of ['credentials.json', 'client.py', 'hunter2', FAKE_KEY]) {
            expect(validateBodies[0]).not.toContain(secret);
        }

        // What the user is told: both names, in one notification and in the output channel.
        expect(toasts()).toHaveLength(1);
        expect(toasts()[0]).toContain('credentials.json');
        expect(toasts()[0]).toContain('funcs/client.py');
        expect(session.log()).toContain('credentials.json: it is named like a credentials file');
        expect(session.log()).toContain('funcs/client.py: it holds an Anthropic API key');
        // Never what the files hold.
        expect(everythingSaid(session)).not.toContain('hunter2');
        expect(everythingSaid(session)).not.toContain(FAKE_KEY);
    });

    it('refuses a bundle that looks like a secret, sends nothing, and names it with why', async () => {
        const dir = writeTree({
            'a.mthds': `domain="d"\n# ${FAKE_KEY}`,
            'credentials.json': '{}',
        });
        const session = makeSession();
        const err = await session.validate(path.join(dir, 'a.mthds')).catch(e => e);
        expect(err).toBeInstanceOf(BackendError);
        expect(err.kind).toBe('tree');
        expect(validateBodies).toHaveLength(0);
        // The file that refuses the method, and the other one that would stay home.
        for (const said of [err.userMessage, err.logMessage]) {
            expect(said).toContain("'a.mthds' (it holds an Anthropic API key)");
            expect(said).toContain("'credentials.json' (it is named like a credentials file)");
            expect(said).not.toContain(FAKE_KEY);
        }
        // Its notification is the consumer's, as for any other failure.
        expect(toasts()).toHaveLength(0);
    });
    it('tells a list once, whatever file is saved, and again only when it changes', async () => {
        const dir = writeTree({ 'METHODS.toml': '', 'a.mthds': 'domain="d"', 'sub/b.mthds': 'domain="d"', 'credentials.json': '{}' });
        const session = makeSession();
        await session.validate(path.join(dir, 'a.mthds'));
        await session.validate(path.join(dir, 'a.mthds'));
        await session.validate(path.join(dir, 'sub', 'b.mthds'));
        expect(toasts()).toHaveLength(1);

        writeFiles(dir, { 'server.key': 'not a deck' });
        await session.validate(path.join(dir, 'a.mthds'));
        expect(toasts()).toHaveLength(2);
        expect(toasts()[1]).toContain('credentials.json, server.key');

        // Nothing left out any more: nothing to say, and the same list is news once it is back.
        fs.rmSync(path.join(dir, 'credentials.json'));
        fs.rmSync(path.join(dir, 'server.key'));
        await session.validate(path.join(dir, 'a.mthds'));
        expect(toasts()).toHaveLength(2);
        writeFiles(dir, { 'credentials.json': '{}', 'server.key': 'not a deck' });
        await session.validate(path.join(dir, 'a.mthds'));
        expect(toasts()).toHaveLength(3);
        expect(validateBodies).toHaveLength(6);
    });

    it('names a few files in the notification and every one in the output channel, which its button opens', async () => {
        const dir = writeTree({ 'a.mthds': 'domain="d"', '1.key': 'x', '2.key': 'x', '3.key': 'x', '4.key': 'x', '5.key': 'x' });
        mockState.showWarningMessage.mockResolvedValueOnce('Show Details');
        const session = makeSession();
        await session.validate(path.join(dir, 'a.mthds'));
        expect(toasts()[0]).toContain('1.key, 2.key, 3.key and 2 more.');
        for (const name of ['1.key', '2.key', '3.key', '4.key', '5.key']) {
            expect(session.log()).toContain(`${name}: it is named like a key file`);
        }
        await vi.waitFor(() => expect(session.output.show).toHaveBeenCalledTimes(1));
    });

    it('names the files left out when the API then refuses the request', async () => {
        const dir = writeTree({ 'a.mthds': 'domain="d"', 'credentials.json': '{}' });
        validateAnswer = { status: 500, body: { type: 'about:blank', title: 'Internal', status: 500, detail: 'It broke.' } };
        const session = makeSession();
        const err = await session.validate(path.join(dir, 'a.mthds')).catch(e => e);
        expect(err).toBeInstanceOf(BackendError);
        expect(err.kind).toBe('api-error');
        expect(toasts()).toHaveLength(1);
        expect(toasts()[0]).toContain('credentials.json');
        // The same list is not told again, failure or not.
        await session.validate(path.join(dir, 'a.mthds')).catch(e => e);
        expect(toasts()).toHaveLength(1);

        // A refused request that left nothing out counts too: the file is news once it is back.
        fs.rmSync(path.join(dir, 'credentials.json'));
        await session.validate(path.join(dir, 'a.mthds')).catch(e => e);
        expect(toasts()).toHaveLength(1);
        writeFiles(dir, { 'credentials.json': '{}' });
        await session.validate(path.join(dir, 'a.mthds')).catch(e => e);
        expect(toasts()).toHaveLength(2);
    });

    it('says nothing when every file is sent', async () => {
        const session = makeSession();
        await session.validate(path.join(writeTree({ 'a.mthds': 'domain="d"', 'notes.txt': 'plain' }), 'a.mthds'));
        expect(toasts()).toHaveLength(0);
        expect(validateBodies[0]).toContain('notes.txt');
    });
});
