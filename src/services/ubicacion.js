import * as Location from 'expo-location';

export async function obtenerCoordenadasOpcionales() {
  try {
    const permiso = await Location.requestForegroundPermissionsAsync();
    if (!permiso.granted) {
      return {
        coordenadas: null,
        advertencia: 'Tarea guardada sin ubicación: no se concedió el permiso GPS.',
      };
    }

    const serviciosActivos = await Location.hasServicesEnabledAsync();
    if (!serviciosActivos) {
      return {
        coordenadas: null,
        advertencia: 'Tarea guardada sin ubicación: activa el GPS para registrar coordenadas.',
      };
    }

    const ubicacion = await Location.getCurrentPositionAsync({});
    return {
      coordenadas: {
        latitud: ubicacion.coords.latitude,
        longitud: ubicacion.coords.longitude,
      },
      advertencia: null,
    };
  } catch {
    return {
      coordenadas: null,
      advertencia: 'Tarea guardada sin ubicación: no se pudo obtener la posición GPS.',
    };
  }
}
