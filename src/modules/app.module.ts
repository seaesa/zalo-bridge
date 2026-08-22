import { Module } from '@nestjs/common';

import { CommonModule } from './common';
import { GenAiModule } from './genai';
import { PassengerModule } from './passenger/passenger.module';
import { TelegramModule } from './telegram';

@Module({
    imports: [
        CommonModule,
        GenAiModule,
        PassengerModule,
        TelegramModule
    ]
})
export class ApplicationModule { }
