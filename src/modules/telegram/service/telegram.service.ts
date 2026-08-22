import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';

import { Config } from '../../common/model';
import { LoggerService } from '../../common/provider';
import { Service } from '../../tokens';
import { CallbackUpdate, InlineKeyboardButton, UpdateHandler } from '../model';

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

interface TelegramUpdate {

    readonly [key: string]: unknown;

    readonly update_id: number;
}

const isTelegramUpdate = (value: unknown): value is TelegramUpdate =>
    isRecord(value) && typeof value.update_id === 'number';

const TELEGRAM_API_BASE_URL = 'https://api.telegram.org';
const GET_UPDATES_TIMEOUT_SECONDS = 25;
const HTTP_TIMEOUT_MS = 35_000;
const POLL_ERROR_BACKOFF_MS = 3_000;
const MAX_TEXT_LENGTH = 4_096;

@Injectable()
export class TelegramService implements OnModuleDestroy {

    private readonly botApiUrl: string;

    private running = false;

    private pollOffset = 0;

    private syncDone = false;

    private updateHandler: UpdateHandler | null = null;

    public constructor(
        @Inject(Service.CONFIG) private readonly config: Config,
        private readonly loggerService: LoggerService
    ) {
        this.botApiUrl = `${TELEGRAM_API_BASE_URL}/bot${this.config.TELEGRAM_BOT_TOKEN}`;
    }

    public start(updateHandler: UpdateHandler): void {

        if (this.running) {
            return;
        }

        this.updateHandler = updateHandler;
        this.running = true;

        void this.pollLoop();
    }

    public onModuleDestroy(): void {
        this.running = false;
    }

    /**
     * Send text to a chat, splitting at 4096 chars; the keyboard rides on the last chunk.
     *
     * @returns The id of the final sent message (the one holding buttons).
     */
    public async sendText(chatId: number, text: string, keyboard?: InlineKeyboardButton[][]): Promise<number> {

        const chunks = this.chunkText(text);
        let messageId = 0;

        for (let index = 0; index < chunks.length; index++) {

            const body: Record<string, unknown> = {
                chat_id: chatId,
                text: chunks[index]
            };

            if (index === chunks.length - 1 && keyboard !== undefined) {
                body.reply_markup = { inline_keyboard: keyboard };
            }

            messageId = this.readMessageId(await this.apiCall('sendMessage', body));
        }

        return messageId;
    }

    public async editMessageText(chatId: number, messageId: number, text: string): Promise<void> {
        await this.apiCall('editMessageText', {
            chat_id: chatId,
            message_id: messageId,
            text
        });
    }

    public async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {

        const body: Record<string, unknown> = { callback_query_id: callbackQueryId };

        if (text !== undefined) {
            body.text = text;
        }

        await this.apiCall('answerCallbackQuery', body);
    }

    private async pollLoop(): Promise<void> {

        while (this.running) {
            try {
                const updates = await this.fetchUpdates();

                if (!this.syncDone) {
                    // First fetch after boot: swallow the backlog so stale buttons never replay.
                    this.syncDone = true;
                    const last = updates.length > 0 ? updates[updates.length - 1].update_id : 0;
                    this.pollOffset = last + 1;
                    continue;
                }

                for (const update of updates) {
                    this.pollOffset = update.update_id + 1;
                    await this.handleUpdate(update);
                }
            } catch (error) {
                this.loggerService.error(`Telegram polling failed: ${this.describeError(error)}`);
                await this.sleep(POLL_ERROR_BACKOFF_MS);
            }
        }
    }

    private async handleUpdate(update: TelegramUpdate): Promise<void> {

        const handler = this.updateHandler;

        if (handler === null || !isRecord(update.callback_query)) {
            return;
        }

        const query = update.callback_query;

        if (!isRecord(query.message)
            || typeof query.id !== 'string'
            || typeof query.data !== 'string') {
            return;
        }

        const message = query.message;

        if (typeof message.message_id !== 'number' || !isRecord(message.chat)
            || typeof message.chat.id !== 'number') {
            return;
        }

        const parsed: CallbackUpdate = {
            callbackQueryId: query.id,
            data: query.data,
            chatId: message.chat.id,
            messageId: message.message_id
        };

        try {
            await handler.onCallbackUpdate(parsed);
        } catch (error) {
            this.loggerService.error(`Callback handler failed: ${this.describeError(error)}`);
        }
    }

    private async fetchUpdates(): Promise<TelegramUpdate[]> {

        const payload = await this.apiCall('getUpdates', {
            timeout: GET_UPDATES_TIMEOUT_SECONDS,
            offset: this.pollOffset
        });

        if (!Array.isArray(payload)) {
            return [];
        }

        const items: unknown[] = payload;

        return items.filter(isTelegramUpdate);
    }

    private readMessageId(payload: unknown): number {

        if (!isRecord(payload) || typeof payload.message_id !== 'number') {
            throw new Error('sendMessage returned an unexpected result');
        }

        return payload.message_id;
    }

    private async apiCall(method: string, body: Record<string, unknown>): Promise<unknown> {

        const response = await fetch(`${this.botApiUrl}/${method}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(HTTP_TIMEOUT_MS)
        });

        const envelope: unknown = await response.json().then((value: unknown) => value, () => null);

        if (!isRecord(envelope) || typeof envelope.ok !== 'boolean') {
            throw new Error(`${method}: unexpected response shape`);
        }

        if (!envelope.ok) {
            throw new Error(`${method} failed (${typeof envelope.description === 'string'
                ? envelope.description
                : 'unknown error'})`);
        }

        return envelope.result;
    }

    private chunkText(text: string): string[] {

        if (text.length <= MAX_TEXT_LENGTH) {
            return [text];
        }

        const chunks: string[] = [];
        let rest = text;

        while (rest.length > MAX_TEXT_LENGTH) {

            let cut = rest.lastIndexOf('\n', MAX_TEXT_LENGTH);

            if (cut <= 0) {
                cut = MAX_TEXT_LENGTH;
            }

            chunks.push(rest.slice(0, cut));
            rest = rest.slice(cut).replace(/^\n/, '');
        }

        if (rest.length > 0) {
            chunks.push(rest);
        }

        return chunks;
    }

    private async sleep(ms: number): Promise<void> {
        await new Promise(resolve => setTimeout(resolve, ms));
    }

    private describeError(error: unknown): string {
        return error instanceof Error ? error.message : String(error);
    }
}
