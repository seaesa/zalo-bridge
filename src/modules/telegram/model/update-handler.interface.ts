import { CallbackUpdate } from './callback-update.model';

export interface UpdateHandler {

    onCallbackUpdate(update: CallbackUpdate): Promise<void>;
}
