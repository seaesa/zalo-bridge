import { Module } from '@nestjs/common';

import { CommonModule } from '../common';
import { GenAiModule } from '../genai';
import { TelegramModule } from '../telegram';
import { Service } from '../tokens';
import { RelayService } from './service';

@Module({
    imports: [
        CommonModule,
        GenAiModule,
        TelegramModule
    ],
    providers: [
        RelayService,
        {
            provide: Service.RELAY_DESTINATION,
            useExisting: RelayService
        }
    ],
    exports: [
        Service.RELAY_DESTINATION
    ]
})
export class RelayModule { }
