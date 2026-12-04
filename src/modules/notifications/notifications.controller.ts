import {
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Param,
  Query,
} from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { CurrentUser, AuthenticatedUser } from '../../common/security/decorators';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifService: NotificationsService) {}

  private resolveEffectiveRole(
    principal: AuthenticatedUser,
    requestedRole?: string,
  ): 'CUSTOMER' | 'DHARMA_KARTHA' {
    const wantsDk = requestedRole
      ? requestedRole.toUpperCase() === 'DHARMA_KARTHA'
      : Boolean(principal.roles?.includes('DHARMA_KARTHA'));
    if (wantsDk && principal.roles?.includes('DHARMA_KARTHA')) {
      return 'DHARMA_KARTHA';
    }
    return 'CUSTOMER';
  }

  @Get()
  async getNotifications(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
  ) {
    const role = this.resolveEffectiveRole(principal, query?.role);
    return this.notifService.getNotificationsByRole(principal.id, role, query);
  }

  @Get('flash')
  async getFlashUpdate(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
  ) {
    const role = this.resolveEffectiveRole(principal, query?.role);
    return this.notifService.getActiveFlashForUser(principal.id, role);
  }

  @Get('unread-count')
  async getUnreadCount(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
  ) {
    const role = this.resolveEffectiveRole(principal, query?.role);
    return this.notifService.getUnreadCountByRole(principal.id, role);
  }

  @Patch(':id/read')
  async markRead(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
    @Param('id') id: string,
  ) {
    const role = this.resolveEffectiveRole(principal, query?.role);
    return this.notifService.markReadByRole(principal.id, parseInt(id, 10), role);
  }

  @Patch('mark-all-read')
  async markAllRead(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
  ) {
    const role = this.resolveEffectiveRole(principal, query?.role);
    return this.notifService.markAllReadByRole(principal.id, role);
  }

  @Post('read-all')
  async readAll(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
  ) {
    const role = this.resolveEffectiveRole(principal, query?.role);
    return this.notifService.markAllReadByRole(principal.id, role);
  }

  @Delete(':id')
  async deleteNotification(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.notifService.deleteCustomerNotification(principal.id, parseInt(id, 10));
  }
}
