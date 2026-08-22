import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { Credentials, Zalo } from 'zca-js';

import { LoggerService } from '../modules/common';

const logger = new LoggerService();

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isCookieArray = (value: unknown): value is Credentials['cookie'] => {
    if (!Array.isArray(value) || value.length === 0) {
        return false;
    }

    return value.every(item => isRecord(item)
        && typeof item.domain === 'string'
        && typeof item.name === 'string'
        && typeof item.value === 'string');
};

const fail = (message: string): never => {

    logger.error(message);
    process.exit(1);
};

const run = async (): Promise<void> => {

    const [cookiePath, imei, userAgent] = process.argv.slice(2);

    if (!cookiePath || !imei || !userAgent) {
        fail('Usage: npm run zalo-login -- <cookie-export.json> <imei> <userAgent>');
    }

    const credentialsPath = process.env.ZALO_CREDENTIALS_PATH
        ?? fail('ZALO_CREDENTIALS_PATH is not set (run through npm run zalo-login so .env is loaded)');

    const parsedCookie: unknown = JSON.parse(await fs.readFile(cookiePath, 'utf8'));

    if (!isCookieArray(parsedCookie)) {
        return fail('Cookie file must be a JSON array of browser cookies (J2TEAM Cookies / Cookie-Editor export)');
    }

    const credentials: Credentials = {
        cookie: parsedCookie,
        imei,
        userAgent
    };

    // Validates the trio against Zalo before anything touches disk.
    await new Zalo({
        selfListen: false,
        checkUpdate: false,
        logging: true
    }).login(credentials);

    logger.info('Zalo login succeeded');

    await fs.mkdir(path.dirname(credentialsPath), { recursive: true });
    await fs.writeFile(credentialsPath, `${JSON.stringify(credentials, null, 4)}\n`, { mode: 0o600 });

    logger.info(`Credentials written to ${credentialsPath}`);
    logger.info('Keep this file secret (it grants full account access); it is gitignored.');
};

void run().catch((error: unknown) => {
    logger.error(`zalo-login failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
});
