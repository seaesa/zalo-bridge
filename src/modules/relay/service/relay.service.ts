import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { Config } from '../../common/model';
import { LoggerService } from '../../common/provider';
import { GenAiService, PromptPairData } from '../../genai';
import {
    CallbackUpdate,
    InlineKeyboardButton,
    TelegramService,
    UpdateHandler
} from '../../telegram';
import { Service } from '../../tokens';
import { PendingSession, RelayDestination, WindowState } from '../model';

const DEFAULT_CONFIRM_TTL_MS = 600_000;

@Injectable()
export class RelayService implements RelayDestination, UpdateHandler, OnModuleDestroy {

    private readonly windows: Map<string, WindowState>;

    private readonly sessions: Map<string, PendingSession>;

    private processing = false;

    public constructor(
        @Inject(Service.CONFIG) private readonly config: Config,
        @Inject(Service.TELEGRAM) private readonly telegramService: TelegramService,
        @Inject(Service.GENAI) private readonly genAiService: GenAiService,
        private readonly loggerService: LoggerService
    ) {
        this.windows = new Map();
        this.sessions = new Map();
    }

    public onApplicationBootstrap(): void {

        this.telegramService.start(this);
        this.loggerService.info(`Relay ready; notifications go to chat ${this.config.TELEGRAM_CHAT_ID}`);
    }

    public onModuleDestroy(): void {

        for (const window of this.windows.values()) {
            this.clearWindowTimers(window);
        }

        this.windows.clear();
        this.sessions.clear();
    }

    public onMessage(threadId: string, content: string): void {

        const window = this.windows.get(threadId) ?? this.createWindow(threadId);

        window.lines.push(`[${this.currentTime()}] ${content}`);

        if (window.quietTimer !== null) {
            clearTimeout(window.quietTimer);
        }

        window.quietTimer = setTimeout(() => void this.flushWindow(threadId), this.config.WINDOW_QUIET_MS);

        if (window.lines.length >= this.config.WINDOW_MAX_MESSAGES
            || Date.now() - window.firstReceivedAt >= this.config.WINDOW_MAX_WAIT_MS) {
            void this.flushWindow(threadId);
        }
    }

    public async onCallbackUpdate(update: CallbackUpdate): Promise<void> {

        const separatorIndex = update.data.indexOf(':');

        if (separatorIndex < 0) {
            await this.safeAnswer(update.callbackQueryId, 'Unknown action');
            return;
        }

        const action = update.data.slice(0, separatorIndex);
        const sessionId = update.data.slice(separatorIndex + 1);
        const session = this.sessions.get(sessionId);

        if (session === undefined) {
            await this.safeAnswer(update.callbackQueryId, 'Unknown request');
            return;
        }

        if (Date.now() > session.expiresAt) {
            this.sessions.delete(sessionId);
            await this.safeAnswer(update.callbackQueryId, 'Expired');
            await this.finalizeSession(update.chatId, update.messageId, '⌛ Confirmation expired.');
            return;
        }

        if (action === 'cancel') {
            this.sessions.delete(sessionId);
            await this.safeAnswer(update.callbackQueryId, 'Cancelled');
            await this.finalizeSession(update.chatId, update.messageId, '❎ Cancelled by user.');
            return;
        }

        if (action !== 'confirm') {
            await this.safeAnswer(update.callbackQueryId, 'Unknown action');
            return;
        }

        await this.confirm(sessionId, session, update);
    }

    private async confirm(sessionId: string, session: PendingSession, update: CallbackUpdate): Promise<void> {

        if (this.processing) {
            await this.safeAnswer(update.callbackQueryId, 'Busy — another request is being processed');
            return;
        }

        this.processing = true;
        this.sessions.delete(sessionId);

        try {
            await this.safeAnswer(update.callbackQueryId, '🛠 Building prompts…');
            await this.finalizeSession(update.chatId, update.messageId, '🛠 Building prompts…');

            const pair: PromptPairData = await this.genAiService.buildPrompts(session.digest);

            await this.telegramService.sendText(
                update.chatId,
                `🤖 HERMES PROMPT\nproject=${pair.projectName} type=${pair.requestType}\n`
                + `repo=${pair.repoUrl || '(none)'}\nclone=${pair.needsClone} existsLocally=${pair.projectExistsLocally}\n\n${pair.hermesPrompt}`
            );
            await this.telegramService.sendText(
                update.chatId,
                `💻 OPENCODE PROMPT\nrequirement: ${pair.clarifiedRequirement}\n\nacceptance:\n`
                + `${pair.completionCriteria.map(item => `- ${item}`).join('\n')}\n\n${pair.opencodePrompt}`
            );
            await this.finalizeSession(
                update.chatId,
                update.messageId,
                `✅ Done — project "${pair.projectName}" (${pair.requestType}). Both prompts delivered above.`
            );
        } catch (error) {
            this.loggerService.error(`Confirm flow failed: ${error instanceof Error ? error.message : String(error)}`);
            await this.finalizeSession(update.chatId, update.messageId, '❌ Prompt building failed.');
        } finally {
            this.processing = false;
        }
    }

    private createWindow(threadId: string): WindowState {

        const window: WindowState = {
            lines: [],
            firstReceivedAt: Date.now(),
            quietTimer: null,
            maxWaitTimer: null
        };

        window.maxWaitTimer = setTimeout(() => void this.flushWindow(threadId), this.config.WINDOW_MAX_WAIT_MS);
        this.windows.set(threadId, window);

        return window;
    }

    private async flushWindow(threadId: string): Promise<void> {

        const window = this.windows.get(threadId);

        if (window === undefined || window.lines.length === 0) {
            return;
        }

        this.clearWindowTimers(window);
        this.windows.delete(threadId);

        const digest = `📩 Zalo batch — ${window.lines.length} message(s)\nthreadId=${threadId}\n\n${window.lines.join('\n')}`;
        const sessionId = randomUUID();
        const ttlMs = this.config.TELEGRAM_CONFIRM_TTL_MS ?? DEFAULT_CONFIRM_TTL_MS;
        const keyboard: InlineKeyboardButton[][] = [[
            { text: '✅ Confirm', callback_data: `confirm:${sessionId}` },
            { text: '❌ Cancel', callback_data: `cancel:${sessionId}` }
        ]];

        const chatId = Number(this.config.TELEGRAM_CHAT_ID);
        const messageId = await this.telegramService.sendText(chatId, digest, keyboard);

        this.sessions.set(sessionId, {
            sessionId,
            digest,
            expiresAt: Date.now() + ttlMs
        });

        this.loggerService.info(`Digest sent (session ${sessionId}, ttl ${ttlMs}ms) -> message ${messageId}`);
    }

    private clearWindowTimers(window: WindowState): void {

        if (window.quietTimer !== null) {
            clearTimeout(window.quietTimer);
            window.quietTimer = null;
        }

        if (window.maxWaitTimer !== null) {
            clearTimeout(window.maxWaitTimer);
            window.maxWaitTimer = null;
        }
    }

    private async finalizeSession(chatId: number, messageId: number, text: string): Promise<void> {
        await this.telegramService.editMessageText(chatId, messageId, text);
    }

    private async safeAnswer(callbackQueryId: string, text: string): Promise<void> {

        try {
            await this.telegramService.answerCallbackQuery(callbackQueryId, text);
        } catch (error) {
            this.loggerService.error(`answerCallbackQuery failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    private currentTime(): string {
        return new Date().toISOString().slice(11, 19);
    }
}
