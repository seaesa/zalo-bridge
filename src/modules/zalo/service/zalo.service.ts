import { Inject, Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import * as fs from 'node:fs/promises';
import { API, Credentials, ThreadType, Zalo } from 'zca-js';

import { Config } from '../../common/model';
import { LoggerService } from '../../common/provider';
import { RelayDestination } from '../../relay';
import { Service } from '../../tokens';

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isCredentials = (value: unknown): value is Credentials =>
    isRecord(value)
    && typeof value.imei === 'string'
    && typeof value.userAgent === 'string'
    && Array.isArray(value.cookie);

@Injectable()
export class ZaloService implements OnApplicationBootstrap, OnModuleDestroy {

    private api: API | null = null;

    public constructor(
        @Inject(Service.CONFIG) private readonly config: Config,
        @Inject(Service.RELAY_DESTINATION) private readonly relayDestination: RelayDestination,
        private readonly loggerService: LoggerService
    ) { }

    public async onApplicationBootstrap(): Promise<void> {

        const rawCredentials: unknown = JSON.parse(
            await fs.readFile(this.config.ZALO_CREDENTIALS_PATH, 'utf8')
        );

        if (!isCredentials(rawCredentials)) {
            throw new Error(
                `Invalid credentials file at ${this.config.ZALO_CREDENTIALS_PATH}; regenerate with npm run zalo-login`
            );
        }

        this.api = await new Zalo({
            selfListen: this.config.LISTEN_MYSELF === '1',
            checkUpdate: false,
            logging: false
        }).login(rawCredentials);

        this.api.listener.on('message', message => this.onIncomingMessage(message));
        this.api.listener.start();

        this.loggerService.info(this.config.ZALO_ALLOWED_THREAD_ID !== undefined && this.config.ZALO_ALLOWED_THREAD_ID !== ''
            ? `Zalo listener started; relaying thread ${this.config.ZALO_ALLOWED_THREAD_ID}`
            : 'Zalo listener started in DISCOVERY mode — incoming user threadIds will be logged');
    }

    public onModuleDestroy(): void {

        if (this.api !== null) {
            this.api.listener.stop();
            this.api = null;
        }
    }

    private onIncomingMessage(message: {
        readonly isSelf: boolean;
        readonly threadId: string;
        readonly type: ThreadType;
        readonly data: { readonly content: unknown };
    }): void {

        if ((message.isSelf && this.config.LISTEN_MYSELF !== '1')
            || message.type !== ThreadType.User
            || typeof message.data.content !== 'string') {

            return;
        }

        if (this.config.ZALO_ALLOWED_THREAD_ID === undefined || this.config.ZALO_ALLOWED_THREAD_ID === '') {
            this.loggerService.info(`[discovery] threadId=${message.threadId} content="${message.data.content.slice(0, 60)}"`);
            return;
        }

        if (message.threadId !== this.config.ZALO_ALLOWED_THREAD_ID) {
            return;
        }

        this.relayDestination.onMessage(message.threadId, message.data.content);
    }
}
