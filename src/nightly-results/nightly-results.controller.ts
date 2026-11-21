import { Body, Controller, Logger, Post, UseGuards } from '@nestjs/common';
import { InternalApiKeyGuard } from './internal-api-key.guard';
import { ApplyNightlyResultsDto } from './dto/nightly-results.dto';
import {
  NightlyResultsService,
  NightlyResultsSummary,
} from './nightly-results.service';

@Controller('internal/jobs')
@UseGuards(InternalApiKeyGuard)
export class NightlyResultsController {
  private readonly logger = new Logger('NightlyResultsController', {
    timestamp: true,
  });

  constructor(private readonly nightlyResultsService: NightlyResultsService) {}

  @Post('nightly-results')
  async applyNightlyResults(
    @Body() body: ApplyNightlyResultsDto,
  ): Promise<NightlyResultsSummary> {
    this.logger.log(
      `Received nightly-results webhook gameDate=${body.gameDate} games=${body.games?.length ?? 0} players=${body.players?.length ?? 0}`,
    );
    return this.nightlyResultsService.applyNightlyResults(body);
  }
}
