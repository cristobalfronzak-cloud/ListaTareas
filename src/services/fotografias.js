import { Directory, File, Paths } from 'expo-file-system';

const PHOTO_DIRECTORY_NAME = 'fotografias-tareas';

function getPhotoDirectory(usuarioId) {
  if (typeof usuarioId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(usuarioId)) {
    throw new Error('Se requiere una sesión activa para guardar fotografías.');
  }
  return new Directory(Paths.document, PHOTO_DIRECTORY_NAME, `usuario-${usuarioId}`);
}

function getUsuarioDelUriAdministrado(uri) {
  if (!uri) return null;
  const rootUri = new Directory(Paths.document, PHOTO_DIRECTORY_NAME).uri.replace(/\/+$/, '');
  const prefix = `${rootUri}/usuario-`;
  if (!uri.startsWith(prefix)) return null;
  const owner = uri.slice(prefix.length).split('/')[0];
  return owner || null;
}

export function fotografiaPerteneceAUsuario(uri, usuarioId) {
  if (!uri) return true;
  const propietario = getUsuarioDelUriAdministrado(uri);
  return propietario === null || propietario === usuarioId;
}

export function referenciaFotograficaPersistidaValida(uri, usuarioId) {
  if (!uri) return true;
  if (typeof usuarioId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(usuarioId)) return false;
  const rootUri = new Directory(Paths.document, PHOTO_DIRECTORY_NAME).uri.replace(/\/+$/, '');
  if (!uri.startsWith(`${rootUri}/`)) return false;
  return fotografiaPerteneceAUsuario(uri, usuarioId);
}

function isManagedPhoto(uri, usuarioId) {
  if (!uri) return false;
  const directoryUri = getPhotoDirectory(usuarioId).uri.replace(/\/+$/, '');
  return uri.startsWith(`${directoryUri}/`);
}

function getExtension(uri) {
  const path = uri.split('?')[0];
  const match = path.match(/\.([a-z0-9]{2,5})$/i);
  const extension = match?.[1]?.toLowerCase();
  return ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(extension) ? extension : 'jpg';
}

export async function conservarFotografia(uri, tareaId, usuarioId) {
  const directory = getPhotoDirectory(usuarioId);
  if (!uri) return { uri: null, creada: false };
  if (!fotografiaPerteneceAUsuario(uri, usuarioId)) {
    throw new Error('La fotografía está asociada a otra cuenta. Selecciona una fotografía propia.');
  }
  if (isManagedPhoto(uri, usuarioId) && new File(uri).exists) {
    return { uri, creada: false };
  }

  directory.create({ idempotent: true, intermediates: true });

  const source = new File(uri);
  if (!source.exists) {
    throw new Error('El archivo de la fotografía ya no está disponible. Selecciónala nuevamente.');
  }

  const extension = getExtension(uri);
  const uniquePart = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const safeTaskId = typeof tareaId === 'string'
    ? tareaId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
    : '';
  if (!safeTaskId) throw new Error('Se requiere un identificador de tarea para guardar la fotografía.');
  const destination = new File(directory, `${safeTaskId}-${uniquePart}.${extension}`);
  try {
    await source.copy(destination);
    if (!destination.exists) {
      throw new Error('No se encontró la copia local de la fotografía.');
    }
    return { uri: destination.uri, creada: true };
  } catch (error) {
    if (destination.exists) destination.delete();
    throw error;
  }
}

export async function eliminarFotografiaConservada(uri, usuarioId) {
  if (!isManagedPhoto(uri, usuarioId)) return;
  const file = new File(uri);
  if (file.exists) file.delete();
}
