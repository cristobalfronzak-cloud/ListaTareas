import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  obtenerCredencialPorCorreo,
  obtenerUsuarioPorId,
  registrarUsuarioEnBase,
} from '../storage/tareas';

const CLAVE_SESION = 'lista-tareas.sesion.v1';
const ALGORITMO = 'PBKDF2-HMAC-SHA256';
const ITERACIONES = 600000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

function normalizarCorreo(correo) {
  return correo.trim().toLowerCase();
}

function validarCorreo(correo) {
  const normalizado = normalizarCorreo(correo);
  return normalizado.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizado);
}

function validarContrasena(contrasena) {
  const longitud = Array.from(contrasena).length;
  return longitud >= 10 && longitud <= 128;
}

function bytesAHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexABytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    throw new Error('Los datos de autenticación guardados no son válidos.');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function compararEnTiempoConstante(esperado, recibido) {
  if (esperado.length !== recibido.length) return false;
  let diferencia = 0;
  for (let index = 0; index < esperado.length; index += 1) {
    diferencia |= esperado[index] ^ recibido[index];
  }
  return diferencia === 0;
}

async function derivarContrasena(contrasena, salt, iteraciones = ITERACIONES) {
  const bytes = await pbkdf2Async(
    sha256,
    new TextEncoder().encode(contrasena),
    salt,
    { c: iteraciones, dkLen: HASH_BYTES, asyncTick: 8 },
  );
  return bytes;
}

async function exigirAlmacenamientoSeguro() {
  if (!(await SecureStore.isAvailableAsync())) {
    throw new Error('El almacenamiento seguro de sesión no está disponible en este dispositivo.');
  }
}

function validarEntrada(correo, contrasena) {
  if (typeof correo !== 'string' || !validarCorreo(correo)) {
    throw new Error('Ingresa un correo electrónico válido.');
  }
  if (typeof contrasena !== 'string' || !validarContrasena(contrasena)) {
    throw new Error('La contraseña debe tener entre 10 y 128 caracteres.');
  }
}

async function guardarSesion(usuario, { cuentaNueva = false } = {}) {
  await exigirAlmacenamientoSeguro();
  try {
    await SecureStore.setItemAsync(
      CLAVE_SESION,
      JSON.stringify({ version: 1, usuarioId: usuario.id }),
      { keychainAccessible: SecureStore.WHEN_UNLOCKED },
    );
  } catch {
    throw new Error(cuentaNueva
      ? 'La cuenta se creó, pero no se pudo guardar la sesión segura. Intenta iniciar sesión nuevamente.'
      : 'No se pudo guardar la sesión de forma segura.');
  }
  return { id: usuario.id, correo: usuario.correo };
}

export async function registrarCuenta(correo, contrasena) {
  validarEntrada(correo, contrasena);
  await exigirAlmacenamientoSeguro();

  const correoNormalizado = normalizarCorreo(correo);
  const salt = await Crypto.getRandomBytesAsync(SALT_BYTES);
  const hash = await derivarContrasena(contrasena, salt);
  let usuario;
  try {
    usuario = await registrarUsuarioEnBase({
      id: Crypto.randomUUID(),
      correo: correoNormalizado,
      correoNormalizado,
      passwordSalt: bytesAHex(salt),
      passwordHash: bytesAHex(hash),
      algoritmo: ALGORITMO,
      iteraciones: ITERACIONES,
      fechaCreacion: new Date().toISOString(),
    });
  } catch (error) {
    if (error?.code === 'EMAIL_TAKEN') throw error;
    throw new Error('No se pudo registrar la cuenta local. Revisa el almacenamiento e inténtalo nuevamente.');
  }
  return guardarSesion(usuario, { cuentaNueva: true });
}

export async function iniciarSesion(correo, contrasena) {
  validarEntrada(correo, contrasena);
  await exigirAlmacenamientoSeguro();

  let usuario;
  try {
    usuario = await obtenerCredencialPorCorreo(normalizarCorreo(correo));
  } catch {
    throw new Error('No se pudo acceder a las cuentas locales. Inténtalo nuevamente.');
  }
  if (!usuario) throw new Error('El correo o la contraseña no son correctos.');
  if (
    usuario.algoritmo !== ALGORITMO ||
    !Number.isInteger(usuario.iteraciones) ||
    usuario.iteraciones < ITERACIONES ||
    usuario.iteraciones > 2000000
  ) {
    throw new Error('No se pudo verificar esta cuenta con el esquema de seguridad disponible.');
  }

  try {
    const salt = hexABytes(usuario.password_salt);
    const hashGuardado = hexABytes(usuario.password_hash);
    if (salt.length !== SALT_BYTES || hashGuardado.length !== HASH_BYTES) {
      throw new Error('Credencial inválida.');
    }
    const hashIngresado = await derivarContrasena(contrasena, salt, usuario.iteraciones);
    if (!compararEnTiempoConstante(hashGuardado, hashIngresado)) {
      throw new Error('Credencial inválida.');
    }
  } catch {
    throw new Error('El correo o la contraseña no son correctos.');
  }

  return guardarSesion({ id: usuario.id, correo: usuario.correo });
}

export async function recuperarSesion() {
  await exigirAlmacenamientoSeguro();
  const valor = await SecureStore.getItemAsync(CLAVE_SESION);
  if (!valor) return null;

  let sesionGuardada;
  try {
    sesionGuardada = JSON.parse(valor);
  } catch {
    await SecureStore.deleteItemAsync(CLAVE_SESION);
    return null;
  }
  if (sesionGuardada?.version !== 1 || typeof sesionGuardada.usuarioId !== 'string') {
    await SecureStore.deleteItemAsync(CLAVE_SESION);
    return null;
  }

  const usuario = await obtenerUsuarioPorId(sesionGuardada.usuarioId);
  if (!usuario) {
    await SecureStore.deleteItemAsync(CLAVE_SESION);
    return null;
  }
  return usuario;
}

export async function cerrarSesion() {
  await exigirAlmacenamientoSeguro();
  await SecureStore.deleteItemAsync(CLAVE_SESION);
}
