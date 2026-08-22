export interface Config {

    readonly API_PORT: number;

    readonly API_PREFIX: string;

    readonly SWAGGER_ENABLE: number;

    readonly JWT_SECRET: string;

    readonly JWT_ISSUER: string;

    readonly HEALTH_TOKEN: string;

    readonly PASSENGERS_ALLOWED: string;

    readonly TELEGRAM_BOT_TOKEN: string;

    readonly TELEGRAM_CHAT_ID: string;

    readonly ZALO_CREDENTIALS_PATH: string;

    readonly WINDOW_QUIET_MS: number;

    readonly WINDOW_MAX_MESSAGES: number;

    readonly WINDOW_MAX_WAIT_MS: number;

    readonly TELEGRAM_CONFIRM_TTL_MS?: number;

    readonly GEMINI_API_KEY: string;

    readonly GEMINI_MODEL?: string;

    readonly ZALO_ALLOWED_THREAD_ID?: string;

}
