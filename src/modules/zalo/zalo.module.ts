import { Module } from '@nestjs/common';

import { CommonModule } from '../common';
import { RelayModule } from '../relay';
import { ZaloService } from './service';

@Module({
    imports: [
        CommonModule,
        RelayModule
    ],
    providers: [
        ZaloService
    ],
    exports: []
})
export class ZaloModule { }
