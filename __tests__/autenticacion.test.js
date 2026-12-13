const sqlite = require('./support/sqliteMock');
const secureStore = require('./support/secureStoreMock');
const {
  cerrarSesion,
  iniciarSesion,
  recuperarSesion,
  registrarCuenta,
} = require('../src/services/autenticacion');
const { obtenerCredencialPorCorreo, registrarUsuarioEnBase } = require('../src/storage/tareas');

beforeEach(async () => {
  await sqlite.clearDatabase();
  secureStore.__items.clear();
  secureStore.isAvailableAsync.mockResolvedValue(true);
});

describe('autenticación local', () => {
  test('registra cuentas con datos válidos y usa un salt distinto por usuario', async () => {
    const first = await registrarCuenta(' Ana@Example.com ', 'clave-segura-123');
    const second = await registrarCuenta('bea@example.com', 'otra-clave-segura-456');
    const firstCredential = await obtenerCredencialPorCorreo('ana@example.com');
    const secondCredential = await obtenerCredencialPorCorreo('bea@example.com');

    expect(first).toEqual({ id: expect.any(String), correo: 'ana@example.com' });
    expect(second.id).not.toBe(first.id);
    expect(firstCredential.algoritmo).toBe('PBKDF2-HMAC-SHA256');
    expect(firstCredential.iteraciones).toBe(600000);
    expect(firstCredential.password_salt).not.toBe(secondCredential.password_salt);
    expect(firstCredential.password_hash).not.toContain('clave-segura-123');
    expect(firstCredential.password_salt).toHaveLength(32);
    expect(firstCredential.password_hash).toHaveLength(64);
    const storedSession = secureStore.__items.get('lista-tareas.sesion.v1');
    expect(JSON.parse(storedSession)).toEqual({ version: 1, usuarioId: second.id });
    expect(storedSession).not.toContain('password');
    expect(storedSession).not.toContain('bea@example.com');
  });

  test('rechaza correo inválido y contraseñas fuera del rango permitido', async () => {
    await expect(registrarCuenta('correo-invalido', 'clave-segura-123'))
      .rejects.toThrow('Ingresa un correo electrónico válido.');
    await expect(registrarCuenta('ana@example.com', 'corta'))
      .rejects.toThrow('La contraseña debe tener entre 10 y 128 caracteres.');
    await expect(registrarCuenta('ana@example.com', 'x'.repeat(129)))
      .rejects.toThrow('La contraseña debe tener entre 10 y 128 caracteres.');
  });

  test('impide registrar un correo existente sin exponer credenciales', async () => {
    await registrarCuenta('ana@example.com', 'clave-segura-123');
    await expect(registrarCuenta('ANA@example.com', 'otra-clave-segura-456'))
      .rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
  });

  test('verifica credenciales correctas y rechaza una contraseña incorrecta', async () => {
    const created = await registrarCuenta('ana@example.com', 'clave-segura-123');

    await expect(iniciarSesion('ANA@example.com', 'clave-segura-123'))
      .resolves.toEqual(created);
    await expect(iniciarSesion('ana@example.com', 'clave-incorrecta-789'))
      .rejects.toThrow('El correo o la contraseña no son correctos.');
  });

  test('recupera una sesión válida, elimina una sesión inválida y cierra sesión', async () => {
    const session = await registrarCuenta('ana@example.com', 'clave-segura-123');
    await expect(recuperarSesion()).resolves.toEqual(session);

    secureStore.__items.set('lista-tareas.sesion.v1', '{malformed');
    await expect(recuperarSesion()).resolves.toBeNull();
    expect(secureStore.__items.has('lista-tareas.sesion.v1')).toBe(false);

    await registrarUsuarioEnBase({
      id: 'usuario-sin-sesion', correo: 'otro@example.com', correoNormalizado: 'otro@example.com',
      passwordSalt: '00', passwordHash: '00', algoritmo: 'PBKDF2-HMAC-SHA256', iteraciones: 600000,
      fechaCreacion: '2025-01-01T00:00:00.000Z',
    });
    secureStore.__items.set('lista-tareas.sesion.v1', JSON.stringify({ version: 1, usuarioId: 'no-existe' }));
    await expect(recuperarSesion()).resolves.toBeNull();
    expect(secureStore.__items.has('lista-tareas.sesion.v1')).toBe(false);

    await iniciarSesion('ana@example.com', 'clave-segura-123');
    await cerrarSesion();
    await expect(recuperarSesion()).resolves.toBeNull();
  });

  test('rechaza datos de sesión guardados con una versión desconocida', async () => {
    await registrarCuenta('ana@example.com', 'clave-segura-123');
    secureStore.__items.set('lista-tareas.sesion.v1', JSON.stringify({ version: 9, usuarioId: 'anything' }));

    await expect(recuperarSesion()).resolves.toBeNull();
    expect(secureStore.__items.has('lista-tareas.sesion.v1')).toBe(false);
  });
});
