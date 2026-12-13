import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

const OPCIONES_PICKER = {
  mediaTypes: ['images'],
  allowsEditing: true,
  aspect: [4, 3],
  quality: 0.8,
};

export async function seleccionarFotografia(usarCamara) {
  if (Platform.OS !== 'web') {
    const permiso = usarCamara
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permiso.granted) {
      const recurso = usarCamara ? 'la cámara' : 'las fotos';
      throw new Error(permiso.canAskAgain
        ? `Permite el acceso a ${recurso} para añadir una fotografía a la tarea.`
        : `El acceso a ${recurso} está bloqueado. Actívalo en la configuración de la aplicación.`);
    }
  }

  const resultado = usarCamara
    ? await ImagePicker.launchCameraAsync(OPCIONES_PICKER)
    : await ImagePicker.launchImageLibraryAsync(OPCIONES_PICKER);

  if (resultado.canceled || !resultado.assets?.[0]?.uri) return null;
  return resultado.assets[0].uri;
}
