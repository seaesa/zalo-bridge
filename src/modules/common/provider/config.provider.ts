import * as Joi from 'joi';

import { Service } from '../../tokens';
import { Config } from '../model';

export const configProvider = {

    provide: Service.CONFIG,
    useFactory: (): Config => {

        const env = process.env;
        const validationSchema = Joi.object<Config>().unknown().keys({
            API_PORT: Joi.number().required(),
            API_PREFIX: Joi.string().required(),
            SWAGGER_ENABLE: Joi.number().required(),
            JWT_SECRET: Joi.string().required(),
            JWT_ISSUER: Joi.string().required(),
            HEALTH_TOKEN: Joi.string().required(),
            PASSENGERS_ALLOWED: Joi.string().valid('yes', 'no').required(),
            TELEGRAM_BOT_TOKEN: Joi.string().required(),
            TELEGRAM_CHAT_ID: Joi.string().required(),
            ZALO_CREDENTIALS_PATH: Joi.string().required(),
            WINDOW_QUIET_MS: Joi.number().min(1000).required(),
            WINDOW_MAX_MESSAGES: Joi.number().min(1).required(),
            WINDOW_MAX_WAIT_MS: Joi.number().min(Joi.ref('WINDOW_QUIET_MS')).required(),
            TELEGRAM_CONFIRM_TTL_MS: Joi.number().min(0).optional(),
            GEMINI_API_KEY: Joi.string().required(),
            GEMINI_MODEL: Joi.string().empty('').optional(),
            ZALO_ALLOWED_THREAD_ID: Joi.string().empty('').optional()
        });

        const result = validationSchema.validate(env);
        if (result.error) {
            throw new Error(`Configuration not valid: ${result.error.message}`);
        }

        return result.value;
    }

};
