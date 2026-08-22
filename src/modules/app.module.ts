import { Module } from '@nestjs/common';

import { CommonModule } from './common';
import { PassengerModule } from './passenger/passenger.module';
import { TelegramModule } from './telegram';

@Module({
    imports: [
        CommonModule,
        PassengerModule,
        TelegramModule
    ]
})
export class ApplicationModule { }
