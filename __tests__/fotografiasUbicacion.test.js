const fileSystem = require('./support/fileSystemMock');
const imagePicker = require('./support/imagePickerMock');
const location = require('./support/locationMock');
const { conservarFotografia, referenciaFotograficaPersistidaValida } = require('../src/services/fotografias');
const { seleccionarFotografia } = require('../src/services/seleccionFotografia');
const { obtenerCoordenadasOpcionales } = require('../src/services/ubicacion');
const { crearTarea, crearUsuario, limpiarAlmacenamiento } = require('./support/fixtures');
const { guardarTareaEnBase } = require('../src/storage/tareas');

beforeEach(async () => {
  await limpiarAlmacenamiento();
  fileSystem.__reset();
  imagePicker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  imagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  imagePicker.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///camera/photo.jpg' }] });
  imagePicker.launchImageLibraryAsync.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///gallery/photo.jpg' }] });
  location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true });
  location.hasServicesEnabledAsync.mockResolvedValue(true);
  location.getCurrentPositionAsync.mockResolvedValue({ coords: { latitude: -33.45, longitude: -70.66 } });
});

describe('selección y almacenamiento local de fotografías', () => {
  test('solicita permiso, abre cámara o galería y devuelve la ruta elegida', async () => {
    await expect(seleccionarFotografia(true)).resolves.toBe('file:///camera/photo.jpg');
    expect(imagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(imagePicker.launchCameraAsync).toHaveBeenCalledWith(expect.objectContaining({ quality: 0.8 }));

    await expect(seleccionarFotografia(false)).resolves.toBe('file:///gallery/photo.jpg');
    expect(imagePicker.requestMediaLibraryPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  test('rechaza permiso de cámara y permiso bloqueado de galería con mensaje', async () => {
    imagePicker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    await expect(seleccionarFotografia(true)).rejects.toThrow('Permite el acceso a la cámara');
    expect(imagePicker.launchCameraAsync).not.toHaveBeenCalled();

    imagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    await expect(seleccionarFotografia(false)).rejects.toThrow('está bloqueado');
    expect(imagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  });

  test('devuelve null si el usuario cancela la selección', async () => {
    imagePicker.launchImageLibraryAsync.mockResolvedValue({ canceled: true, assets: [] });
    await expect(seleccionarFotografia(false)).resolves.toBeNull();
  });

  test('copia un archivo seleccionado a la carpeta persistente y valida la cuenta', async () => {
    const source = 'file:///picker/photo.PNG';
    fileSystem.__files.add(source);
    expect(new fileSystem.File(source).exists).toBe(true);

    const result = await conservarFotografia(source, 'task-1', 'user-a');

    expect(result.creada).toBe(true);
    expect(result.uri).toMatch(/^file:\/\/\/app-documents\/fotografias-tareas\/usuario-user-a\//);
    expect(fileSystem.__files.has(result.uri)).toBe(true);
    expect(referenciaFotograficaPersistidaValida(result.uri, 'user-a')).toBe(true);
    expect(referenciaFotograficaPersistidaValida(result.uri, 'user-b')).toBe(false);
  });

  test('rechaza rutas fuera del almacenamiento permitido al guardar tarea', async () => {
    await crearUsuario('user-a');
    const task = crearTarea('bad-photo', 'user-a', { fotoUri: 'file:///somewhere/private.jpg' });

    await expect(guardarTareaEnBase(task)).rejects.toThrow('no pertenece a esta cuenta o no está guardada localmente');
    expect(referenciaFotograficaPersistidaValida(task.fotoUri, 'user-a')).toBe(false);
  });

  test('mantiene el destino dentro de la carpeta del usuario ante un ID de tarea con separadores', async () => {
    const source = 'file:///picker/path-traversal.jpg';
    fileSystem.__files.add(source);

    const result = await conservarFotografia(source, '../../outside', 'user-a');

    expect(result.uri).toMatch(/^file:\/\/\/app-documents\/fotografias-tareas\/usuario-user-a\//);
    expect(result.uri).not.toContain('../');
    expect(referenciaFotograficaPersistidaValida(result.uri, 'user-a')).toBe(true);
  });

  test('reporta archivo ausente o errores de copia y limpia la copia parcial', async () => {
    await expect(conservarFotografia('file:///picker/missing.jpg', 'task-1', 'user-a'))
      .rejects.toThrow('ya no está disponible');

    const source = 'file:///picker/fails.jpg';
    fileSystem.__files.add(source);
    fileSystem.__copyError = new Error('disk full');
    await expect(conservarFotografia(source, 'task-2', 'user-a')).rejects.toThrow('disk full');
    expect([...fileSystem.__files].some((uri) => uri.includes('task-2-'))).toBe(false);
  });
});

describe('ubicación opcional', () => {
  test('devuelve coordenadas al conceder permiso y tener GPS activo', async () => {
    await expect(obtenerCoordenadasOpcionales()).resolves.toEqual({
      coordenadas: { latitud: -33.45, longitud: -70.66 },
      advertencia: null,
    });
  });

  test('permite continuar sin ubicación si el usuario deniega el permiso', async () => {
    location.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false });
    await expect(obtenerCoordenadasOpcionales()).resolves.toMatchObject({
      coordenadas: null,
      advertencia: expect.stringContaining('no se concedió el permiso GPS'),
    });
    expect(location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  test('maneja GPS desactivado y errores del servicio de ubicación', async () => {
    location.hasServicesEnabledAsync.mockResolvedValue(false);
    await expect(obtenerCoordenadasOpcionales()).resolves.toMatchObject({
      coordenadas: null,
      advertencia: expect.stringContaining('activa el GPS'),
    });

    location.hasServicesEnabledAsync.mockRejectedValue(new Error('location unavailable'));
    await expect(obtenerCoordenadasOpcionales()).resolves.toMatchObject({
      coordenadas: null,
      advertencia: expect.stringContaining('no se pudo obtener la posición GPS'),
    });

    location.hasServicesEnabledAsync.mockResolvedValue(true);
    location.getCurrentPositionAsync.mockRejectedValue(new Error('position unavailable'));
    await expect(obtenerCoordenadasOpcionales()).resolves.toMatchObject({
      coordenadas: null,
      advertencia: expect.stringContaining('no se pudo obtener la posición GPS'),
    });
  });
});
