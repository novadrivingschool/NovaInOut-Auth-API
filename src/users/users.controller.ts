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
  Query,
  ParseEnumPipe,
  StreamableFile,
  BadRequestException,
  UploadedFile,
  UseInterceptors,
  NotFoundException,
  UseGuards,
  ForbiddenException,
  ValidationPipe,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { CredentialsEmailService } from './credentials-email/credentials-email.service';
import { SendCredentialsEmailDto } from './credentials-email/credentials-email.dto';
import { Role, User } from './entities/user.entity';
import { UpdateViewPermissionsDto } from './dto/update-view-permissions.dto';
import { UnlockPermissionsDto } from './dto/unlock-permissions.dto';
import { UNLOCK_HEADER, assertUnlocked, unlockPermissions } from './permissions-unlock';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { RequireView, SuperAdminAlways } from '../auth/decorators/require-view.decorator';
import { ViewAccessGuard } from '../auth/guards/view-access.guard';
import { CreateUserDto } from './dto/create-user.dto';
import { BulkReportDto, BulkTemplateDto, BulkUsersDto } from './dto/bulk-users.dto';
import { FileInterceptor } from '@nestjs/platform-express';
import { UsersExcelService } from './bulk/users-excel.service';
import {
  BULK_MAX_FILE_BYTES,
  parseBulkSheet,
  type BulkMode,
} from './bulk/bulk-columns';
import { UpdateUserDto } from './dto/update-user.dto';
import { QueryFiltersDto } from './dto/query-filters.dto';
import { assertDevActivityBotChangeAllowed } from './dev-activity-bot.policy';
import { assertDevtoolsChangeAllowed } from './devtools.policy';
// import { Public } from '../auth/decorators/public.decorator'; // Usa esto si alguna ruta debe ser pública

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('users')
@ApiBearerAuth() // 👈 Swagger mostrará que requiere Bearer token (guard global ya lo exige)
// F47: lecturas solo para quien tenga alguna vista que las consume; escrituras, solo admin (ver cada método).
@RequireView('users', 'screenshots', 'external-activity-report', 'live-staff-activity', 'admin-dashboard')
@UseGuards(ViewAccessGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly excelService: UsersExcelService,
    private readonly credentialsEmailService: CredentialsEmailService,
  ) {}

  private xlsx(buffer: Buffer, filename: string): StreamableFile {
    return new StreamableFile(buffer, {
      type: XLSX_MIME,
      disposition: `attachment; filename="${filename}"`,
    });
  }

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

  /** Plantilla .xlsx: vacía para altas; precargada con los usuarios filtrados para ediciones. */
  @Post('bulk/template')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @HttpCode(200)
  @ApiBody({ type: BulkTemplateDto })
  async bulkTemplate(
    @Body() dto: BulkTemplateDto,
    @Req() req?: { user?: { roles?: string[] } },
  ): Promise<StreamableFile> {
    const isSuperAdmin = !!req?.user?.roles?.includes(Role.SUPER_ADMIN);
    if (dto.mode === 'create') {
      return this.xlsx(
        await this.excelService.createTemplate(isSuperAdmin),
        'nova-users-create-template.xlsx',
      );
    }
    const users = await this.usersService.findAllFiltered(dto.filter ?? {});
    if (!users.length) {
      throw new BadRequestException(
        'There are no users to edit with the current filters.',
      );
    }
    return this.xlsx(
      await this.excelService.updateTemplate(users, isSuperAdmin),
      'nova-users-edit-template.xlsx',
    );
  }

  /**
   * Lee y valida el .xlsx subido SIN guardar nada: devuelve las filas normalizadas y sus errores
   * para que el front las muestre y luego las envíe por lotes a `POST/PATCH /users/bulk`.
   */
  @Post('bulk/parse')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: BULK_MAX_FILE_BYTES, files: 1 },
    }),
  )
  async bulkParse(
    @Query('mode', new ParseEnumPipe(['create', 'update'])) mode: BulkMode,
    @UploadedFile() file?: Express.Multer.File,
    @Req() req?: { user?: { roles?: string[] } },
  ) {
    if (!file) throw new BadRequestException('Attach the .xlsx file in the "file" field');
    // Un .xlsx es un zip: debe empezar por "PK". La extensión sola no prueba nada.
    const isZip = file.buffer?.length > 4 && file.buffer[0] === 0x50 && file.buffer[1] === 0x4b;
    if (!file.originalname.toLowerCase().endsWith('.xlsx') || !isZip) {
      throw new BadRequestException('Only .xlsx files are supported');
    }
    const sheet = await this.excelService.readSheet(file.buffer);
    return parseBulkSheet(
      mode,
      sheet,
      !!req?.user?.roles?.includes(Role.SUPER_ADMIN),
    );
  }

  /** Resultado de una carga masiva en .xlsx. */
  @Post('bulk/report')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @HttpCode(200)
  @ApiBody({ type: BulkReportDto })
  async bulkReport(@Body() dto: BulkReportDto): Promise<StreamableFile> {
    // Se reconstruye cada fila con tipos conocidos: el cliente no controla el contenido de las celdas.
    const results = dto.results.map((r) => ({
      row: Number.isFinite(Number(r.row)) ? Number(r.row) : 0,
      key: String(r.key ?? '').slice(0, 200),
      ok: r.ok === true,
      employee_number: r.employee_number ? String(r.employee_number).slice(0, 50) : undefined,
      error: r.error ? String(r.error).slice(0, 500) : undefined,
    }));
    return this.xlsx(
      await this.excelService.resultReport(results),
      'nova-users-bulk-results.xlsx',
    );
  }

  /** Reporte de usuarios en .xlsx con los mismos filtros del listado (sin paginar). */
  @Post('export')
  @HttpCode(200)
  async exportUsers(
    @Body(new ValidationPipe({ transform: true })) filters: QueryFiltersDto,
  ): Promise<StreamableFile> {
    const users = await this.usersService.findAllFiltered(filters);
    const summary = [
      `Status: ${filters.isActive === undefined ? 'All' : filters.isActive ? 'Active' : 'Inactive'}`,
      `Roles: ${filters.roles?.length ? filters.roles.join(', ') : 'All'}`,
      `Search: ${filters.search?.trim() || '-'}`,
    ];
    return this.xlsx(
      await this.excelService.usersReport(users, summary),
      'nova-users.xlsx',
    );
  }

  /** Alta masiva: cada fila es independiente; la respuesta trae el resultado por fila. */
  @Post('bulk')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @HttpCode(200)
  @ApiBody({ type: BulkUsersDto })
  @ApiOkResponse({ description: 'Resultado por fila (total, succeeded, failed, results)' })
  bulkCreate(
    @Body() dto: BulkUsersDto,
    @Req() req?: { user?: { roles?: string[] } },
  ) {
    return this.usersService.bulkCreate(dto.rows, req?.user?.roles);
  }

  /** Edición masiva por `employee_number`. Declarada antes de `PATCH :id` para no chocar con la ruta. */
  @Patch('bulk')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @HttpCode(200)
  @ApiBody({ type: BulkUsersDto })
  @ApiOkResponse({ description: 'Resultado por fila (total, succeeded, failed, results)' })
  bulkUpdate(
    @Body() dto: BulkUsersDto,
    @Req() req?: { user?: { roles?: string[] } },
  ) {
    return this.usersService.bulkUpdate(dto.rows, req?.user?.roles);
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

  /**
   * Restablece la contraseña por defecto y envía por correo employee number + contraseña a los
   * usuarios indicados (máx. CREDENTIALS_EMAIL_MAX_USERS por petición). Resultado por usuario.
   * Debe declararse ANTES de `:id/...` para que "credentials-email" no se tome como un id.
   */
  @Post('credentials-email')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @HttpCode(200)
  async sendCredentialsEmail(
    @Body() dto: SendCredentialsEmailDto,
    @Req() req?: { user?: { userId?: string; roles?: string[] } },
  ) {
    return this.credentialsEmailService.send(dto.userIds, {
      userId: req?.user?.userId,
      roles: req?.user?.roles,
    });
  }

  /** Restablece la contraseña a la inicial por defecto. Un admin no puede resetear a un super_admin. */
  @Post(':id/reset-password')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @RequireView('users')
  @UseGuards(RolesGuard)
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Contraseña restablecida a la inicial' })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  async resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req?: { user?: { roles?: string[] } },
  ): Promise<void> {
    const target = await this.usersService.findOne(id);
    if (!target) throw new NotFoundException('User not found');
    if (
      target.roles?.includes(Role.SUPER_ADMIN) &&
      !req?.user?.roles?.includes(Role.SUPER_ADMIN)
    ) {
      throw new ForbiddenException("Only a super admin can reset a super admin's password");
    }
    await this.usersService.resetPasswordToDefault(id);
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
