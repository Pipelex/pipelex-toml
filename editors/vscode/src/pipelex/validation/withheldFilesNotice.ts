import * as vscode from 'vscode';
import type { SecretFinding } from '@pipelex/sdk';

/** The notification's button, which opens the output channel holding every name and why. */
export const SHOW_DETAILS_CHOICE = 'Show Details';

/** How many files the notification names before it counts the rest. */
const NAMED_IN_NOTIFICATION = 3;

/**
 * Tells the user which files of a method's tree the API client left out of what it
 * sends, since each looks like a secret.
 *
 * A validation runs on every save, so a tree's list is told when it changes and not
 * again while it stays the same: one notification naming the files, and one line per
 * file in the output channel, which keeps them all with why. A tree whose files all
 * travel is forgotten, so a file left out again later is told again. The memory lasts
 * for the session, and is shared by every analysis, on save and on opening the
 * method graph, through the {@link BackendFactory}.
 *
 * A finding names a file and what kind of secret it looks like, never what it holds.
 */
export class WithheldFilesNotice {
    /** The list last told, by the root of its method tree. */
    private readonly told = new Map<string, string>();

    constructor(private readonly output: vscode.OutputChannel) {}

    /** `files` is what a validation of the tree rooted at `root` left out: empty when it sent every file. */
    report(root: string, files: readonly SecretFinding[]): void {
        if (files.length === 0) {
            this.told.delete(root);
            return;
        }
        const list = JSON.stringify(files.map(file => [file.path, file.reason]));
        if (this.told.get(root) === list) return;
        this.told.set(root, list);

        this.output.appendLine(
            `pipelex: left out of what is sent to the Pipelex API, from the method tree rooted at ${root}, ` +
            `since each looks like a secret:`,
        );
        for (const file of files) {
            this.output.appendLine(`  ${describeWithheldFile(file)}`);
        }
        void vscode.window.showWarningMessage(noticeMessage(files), SHOW_DETAILS_CHOICE).then(choice => {
            if (choice === SHOW_DETAILS_CHOICE) this.output.show(true);
        });
    }
}

/** A file and why it stays home, in words that quote nothing of it. */
function describeWithheldFile(file: SecretFinding): string {
    return `${file.path}: ${file.reason}`;
}

function noticeMessage(files: readonly SecretFinding[]): string {
    const named = files.slice(0, NAMED_IN_NOTIFICATION).map(file => file.path).join(', ');
    const others = files.length - NAMED_IN_NOTIFICATION;
    return `Files that look like secrets are left out of what is sent to the Pipelex API for validation: ` +
        `${named}${others > 0 ? ` and ${others} more` : ''}. ` +
        `If the method reads one of them, the validation may report it as missing.`;
}
