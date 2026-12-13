import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  SafeAreaView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { styles } from '../../App.styles';

export default function PantallaAutenticacion({ onLogin, onRegister, errorInicial }) {
  const [modo, setModo] = useState('login');
  const [correo, setCorreo] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [error, setError] = useState(errorInicial || null);
  const [ocupado, setOcupado] = useState(false);
  const esRegistro = modo === 'register';

  useEffect(() => {
    if (errorInicial) setError(errorInicial);
  }, [errorInicial]);

  const enviar = async () => {
    if (ocupado) return;
    setError(null);
    if (esRegistro && contrasena !== confirmacion) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setOcupado(true);
    try {
      if (esRegistro) await onRegister(correo, contrasena);
      else await onLogin(correo, contrasena);
      setContrasena('');
      setConfirmacion('');
    } catch (authError) {
      setError(authError?.message || 'No se pudo completar la autenticación. Inténtalo nuevamente.');
    } finally {
      setOcupado(false);
    }
  };

  const cambiarModo = () => {
    setModo(esRegistro ? 'login' : 'register');
    setError(null);
    setContrasena('');
    setConfirmacion('');
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.authScreen}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.authScrollContent}
          keyboardShouldPersistTaps="handled"
        >
        <View style={styles.authCard}>
          <Text style={styles.authTitle}>{esRegistro ? 'Crear cuenta' : 'Iniciar sesión'}</Text>
          <Text style={styles.authSubtitle}>
            {esRegistro
              ? 'Tus tareas se guardan por cuenta. Los datos antiguos se conservarán en la primera cuenta creada.'
              : 'Ingresa con la cuenta local guardada en este dispositivo.'}
          </Text>

          {error && (
            <View accessibilityRole="alert" style={[styles.notice, styles.noticeError]}>
              <Text style={styles.noticeText}>{error}</Text>
            </View>
          )}

          <Text style={styles.label}>Correo electrónico</Text>
          <TextInput
            style={styles.authInput}
            value={correo}
            onChangeText={setCorreo}
            placeholder="nombre@correo.com"
            placeholderTextColor="#94A3B8"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            editable={!ocupado}
            maxLength={254}
            returnKeyType="next"
          />

          <Text style={styles.label}>Contraseña</Text>
          <TextInput
            style={styles.authInput}
            value={contrasena}
            onChangeText={setContrasena}
            placeholder={esRegistro ? 'Mínimo 10 caracteres' : 'Tu contraseña'}
            placeholderTextColor="#94A3B8"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={esRegistro ? 'new-password' : 'current-password'}
            textContentType={esRegistro ? 'newPassword' : 'password'}
            editable={!ocupado}
            maxLength={128}
            returnKeyType={esRegistro ? 'next' : 'done'}
            onSubmitEditing={esRegistro ? undefined : enviar}
          />

          {esRegistro && (
            <>
              <Text style={styles.label}>Confirmar contraseña</Text>
              <TextInput
                style={styles.authInput}
                value={confirmacion}
                onChangeText={setConfirmacion}
                placeholder="Repite la contraseña"
                placeholderTextColor="#94A3B8"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                editable={!ocupado}
                maxLength={128}
                returnKeyType="done"
                onSubmitEditing={enviar}
              />
            </>
          )}

          <TouchableOpacity
            style={[styles.authSubmitButton, ocupado && styles.buttonDisabled]}
            onPress={enviar}
            activeOpacity={0.8}
            disabled={ocupado}
          >
            {ocupado && <ActivityIndicator size="small" color="#FFFFFF" />}
            <Text style={styles.authSubmitText}>
              {ocupado ? 'Procesando…' : esRegistro ? 'Crear cuenta' : 'Iniciar sesión'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={cambiarModo} disabled={ocupado} style={styles.authModeButton}>
            <Text style={styles.authModeText}>
              {esRegistro ? '¿Ya tienes cuenta? Inicia sesión' : '¿Primera vez? Crear cuenta'}
            </Text>
          </TouchableOpacity>
          <Text style={styles.authLocalHint}>Autenticación local. No hay autenticación remota.</Text>
        </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
