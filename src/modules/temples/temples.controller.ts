import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { TemplesService } from './temples.service';
import { Public, AdminOnly } from '../../common/security/decorators';

@Controller('temples')
export class TemplesController {
  constructor(private readonly templesService: TemplesService) {}

  @Public()
  @Get()
  async getTemples(
    @Query('lang') lang?: string,
    @Query('q') q?: string,
    @Query('deity') deity?: string,
    @Query('state') state?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    const data = await this.templesService.getTemples({ lang, q, deity, state, includeInactive });
    return {
      success: true,
      data,
      total: data.length,
    };
  }

  @Public()
  @Get('nearby')
  async getNearbyTemples(
    @Query('latitude') latitude?: string,
    @Query('longitude') longitude?: string,
    @Query('radiusKm') radiusKm?: string,
    @Query('deity') deity?: string,
    @Query('templeType') templeType?: string,
    @Query('q') q?: string,
    @Query('lang') lang?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('sort') sort?: string,
  ) {
    return this.templesService.findNearbyTemples({
      latitude,
      longitude,
      radiusKm,
      deity,
      templeType,
      q,
      lang,
      page,
      limit,
      sort,
    });
  }

  @Public()
  @Get(':id')
  async getTempleById(
    @Param('id') id: string,
    @Query('lang') lang?: string,
  ) {
    const data = await this.templesService.getTempleById(id, lang);
    return {
      success: true,
      data,
    };
  }

  @AdminOnly()
  @Post()
  async createTemple(@Body() body: any) {
    const data = await this.templesService.createTemple(body);
    return {
      success: true,
      data,
      message: 'Temple created successfully',
    };
  }

  @AdminOnly()
  @Put(':id')
  async updateTemple(@Param('id') id: string, @Body() body: any) {
    const data = await this.templesService.updateTemple(id, body);
    return {
      success: true,
      data,
      message: 'Temple updated successfully',
    };
  }

  @AdminOnly()
  @Delete(':id')
  async deleteTemple(@Param('id') id: string) {
    const success = await this.templesService.deleteTemple(id);
    return {
      success,
      message: success ? 'Temple deleted successfully' : 'Failed to delete temple',
    };
  }
}
