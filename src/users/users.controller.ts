import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiBearerAuth,
} from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  NotFoundException,
  UseGuards,
  ForbiddenException,
  ValidationPipe,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { Role, User } from './entities/user.entity';
import { UpdateViewPermissionsDto } from './dto/update-view-permissions.dto';
import { UnlockPermissionsDto } from './dto/unlock-permissions.dto';
import { UNLOCK_HEADER, assertUnlocked, unlockPermissions } from './permissions-unlock';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { RequireView, SuperAdminAlways } from '../auth/decorators/require-view.decorator';
import { ViewAccessGuard } from '../auth/guards/view-access.guard';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { QueryFiltersDto } from './dto/query-filters.dto';
import { assertDevActivityBotChangeAllowed } from './dev-activity-bot.policy';
import { assertDevtoolsChangeAllowed } from './devtools.policy';
// import { Public } from '../auth/decorators/public.decorator'; // Usa esto si alguna ruta debe ser pública

@ApiTags('users')
@ApiBearerAuth() // 👈 Swagger mostrará que requiere Bearer token (guard global ya lo exige)
// F47: lecturas solo para quien tenga alguna vista que las consume; escrituras, solo admin (ver cada método).
@RequireView('users', 'screenshots', 'external-activity-report', 'live-staff-activity', 'admin-dashboard')
@UseGuards(ViewAccessGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  /** Asignar o cambiar roles (p. ej. a super_admin) es solo de super_admin: evita la auto-escalada. */
  private assertRolesChangeAllowed(
    actorRoles: string[] | undefined,
    roles: unknown,
  ): void {
    if (roles === undefined) return;
    if (!actorRoles?.includes(Role.SUPER_ADMIN)) {
      throw new ForbiddenException('Only a super admin can change roles');
    }
  }

  // Si quisieras permitir registro público, podrías abrirlo con:
  // @Public()
  @Post()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @HttpCode(201)
  @ApiBody({
    description: 'Payload para crear usuario',
    type: CreateUserDto,
    examples: {
      admin: {
        summary: 'Crear admin',
        value: {
          email: 'admin@example.com',
          password: 'StrongPass123',
          roles: ['admin'],
          isActive: true,
        },
      },
      customer: {
        summary: 'Crear cliente',
        value: { email: 'cliente@example.com', password: 'StrongPass123' },
      },
    },
  })
  @ApiCreatedResponse({
    type: User,
    description: 'Usuario creado exitosamente',
  })
  @ApiBadRequestResponse({
    description: 'Datos inválidos o email ya registrado',
  })
  create(
    @Body() dto: CreateUserDto,
    @Req() req?: { user?: { roles?: string[] } },
  ) {
    assertDevActivityBotChangeAllowed(req?.user?.roles, dto.profile);
    assertDevtoolsChangeAllowed(req?.user?.roles, dto.profile);
    this.assertRolesChangeAllowed(req?.user?.roles, dto.roles);
    return this.usersService.create(dto);
  }

  @Get()
  @ApiOkResponse({
    type: User,
    isArray: true,
    description: 'Lista de usuarios',
  })
  findAll() {
    return this.usersService.findAll();
  }

  @Get('active')
  @HttpCode(200)
  getActiveUsers() {
    return this.usersService.findActiveUsers();
  }

  @Post('filter')
  @SuperAdminAlways() // la consola de permisos necesita listar usuarios
  getFilteredUsers(
    @Body(new ValidationPipe({ transform: true })) filters: QueryFiltersDto,
  ) {
    return this.usersService.filter(filters);
  }

  @Get(':id')
  @ApiOkResponse({ type: User, description: 'Usuario encontrado' })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  async findOne(@Param('id') id: string) {
    const user = await this.usersService.findOne(id);
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  @Patch(':id')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @ApiBody({
    description: 'Campos a actualizar (todos opcionales)',
    type: UpdateUserDto,
    examples: {
      emailYRoles: {
        summary: 'Cambiar email y roles',
        value: { email: 'nuevo@example.com', roles: ['employee'] },
      },
      password: {
        summary: 'Cambiar password',
        value: { password: 'NewPass123' },
      },
      desactivar: { summary: 'Desactivar usuario', value: { isActive: false } },
    },
  })
  @ApiOkResponse({ type: User, description: 'Usuario actualizado' })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  @ApiBadRequestResponse({
    description: 'Datos inválidos o sin campos para actualizar',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @Req() req?: { user?: { roles?: string[] } },
  ) {
    assertDevActivityBotChangeAllowed(req?.user?.roles, dto.profile);
    assertDevtoolsChangeAllowed(req?.user?.roles, dto.profile);
    this.assertRolesChangeAllowed(req?.user?.roles, dto.roles);
    return this.usersService.update(id, dto);
  }

  /** Valida la contraseña del módulo de permisos (variable de entorno) y emite un token de 15 min. */
  @Post('permissions/unlock')
  @HttpCode(200)
  @Roles(Role.SUPER_ADMIN)
  @SuperAdminAlways()
  @UseGuards(RolesGuard)
  unlockPermissions(
    @Body() dto: UnlockPermissionsDto,
    @Req() req?: { user?: { userId?: string } },
  ) {
    return unlockPermissions(req?.user?.userId ?? '', dto.password);
  }

  /**
   * Vistas del front que puede abrir el usuario. Solo super_admin: un admin no puede
   * otorgarse (ni otorgar) vistas, así que no hay auto-escalada por esta vía.
   */
  @Put(':id/view-permissions')
  @Roles(Role.SUPER_ADMIN)
  @SuperAdminAlways()
  @UseGuards(RolesGuard)
  @ApiBody({ type: UpdateViewPermissionsDto })
  @ApiOkResponse({ description: 'Vistas actualizadas' })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  @ApiBadRequestResponse({ description: 'Vista desconocida' })
  setViewPermissions(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateViewPermissionsDto,
    @Headers(UNLOCK_HEADER) unlockToken?: string,
    @Req() req?: { user?: { userId?: string } },
  ) {
    // Candado de contraseña deshabilitado (04-nov-2026): ya no se exige el token de desbloqueo.
    // assertUnlocked(req?.user?.userId ?? '', unlockToken);
    return this.usersService.setViewPermissions(id, dto.viewPermissions);
  }

  @Delete(':id')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Usuario eliminado' })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }
}
