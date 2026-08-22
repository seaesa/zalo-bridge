import { Module } from '@nestjs/common';

import { CommonModule } from '../common';
import { Service } from '../tokens';

import { TelegramService } from './service';

@Module({
    imports: [
        CommonModule
    ],
    providers: [
        {
            provide: Service.TELEGRAM,
            useClass: TelegramService
        }
    ],
    exports: [
        Service.TELEGRAM
    ]
})
export class TelegramModule { }
