import { Module } from '@nestjs/common';

import { CommonModule } from './common';
import { GenAiModule } from './genai';
import { PassengerModule } from './passenger/passenger.module';
import { RelayModule } from './relay';
import { TelegramModule } from './telegram';
import { ZaloModule } from './zalo';

@Module({
    imports: [
        CommonModule,
        GenAiModule,
        PassengerModule,
        RelayModule,
        TelegramModule,
        ZaloModule
    ]
})
export class ApplicationModule { }
