import * as fs from 'node:fs/promises';

import { Credentials, Zalo } from 'zca-js';

import { LoggerService } from '../modules/common';

const logger = new LoggerService();

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isCredentials = (value: unknown): value is Credentials => {

    if (!isRecord(value)) {
        return false;
    }

    return typeof value.imei === 'string'
        && typeof value.userAgent === 'string'
        && Array.isArray(value.cookie);
};

const fail = (message: string): never => {

    logger.error(message);
    process.exit(1);
};

const run = async (): Promise<void> => {

    const command = process.argv.slice(2)[0]
        ?? fail('Usage: npm run zalo-user-id -- [friends | <userId>]');

    const credentialsPath = process.env.ZALO_CREDENTIALS_PATH
        ?? fail('ZALO_CREDENTIALS_PATH is not set (run through npm so .env is loaded)');

    const rawCredentials: unknown = JSON.parse(await fs.readFile(credentialsPath, 'utf8'));

    if (!isCredentials(rawCredentials)) {
        return fail(`Invalid credentials file at ${credentialsPath}; regenerate with npm run zalo-login`);
    }

    const api = await new Zalo({
        selfListen: false,
        checkUpdate: false,
        logging: false
    }).login(rawCredentials);

    if (command === 'friends') {
        const friends = await api.getAllFriends(1000);

        for (const friend of friends) {
            logger.info(`${friend.userId}  ${friend.displayName}`);
        }

        logger.info(`Total friends listed: ${friends.length}`);
        return;
    }

    if (!/^\d{8,}$/.test(command)) {
        fail('Usage: npm run zalo-user-id -- [friends | <userId>] (userIds come from "friends" list or the discovery log)');
    }

    const response = await api.getUserInfo(command);
    const profile = Object.values(response.changed_profiles).find(entry => entry.userId === command);

    if (!profile) {
        return fail(`No profile found for userId ${command}`);
    }

    logger.info(`${profile.userId}  ${profile.displayName}`);
};

void run().catch((error: unknown) => {
    logger.error(`zalo-user-id failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
});
