# ListaTareasApp

Aplicación móvil de gestión de tareas desarrollada con React Native y Expo. Permite administrar tareas por cuenta, asociar fotografías y coordenadas GPS, importar tareas de una API de demostración y conservar cambios pendientes localmente.

## Objetivo

Extender una lista de tareas móvil con persistencia offline, autenticación local, aislamiento entre cuentas, uso opcional de cámara y ubicación, integración REST y pruebas automatizadas sin depender de Android para la suite unitaria.

## Tecnologías

- JavaScript y React Native `0.88.1`.
- Expo SDK `~58.0.26` y React `19.3.0`.
- SQLite con `expo-sqlite`.
- `expo-image-picker`, `expo-file-system`, `expo-location` y `expo-network`.
- `expo-secure-store` y `expo-crypto` para sesión y generación de datos aleatorios.
- `@noble/hashes` para PBKDF2-HMAC-SHA-256.
- Jest `~30.5.2` y `jest-expo` `~58.0.16`.

## Requisitos

- Node.js y npm.
- Para las pruebas que usan `node:sqlite`, una versión de Node que incluya ese módulo. La suite se ejecutó con Node `v24.22.0`.
- Un entorno compatible con Expo SDK 58 para iniciar la aplicación. La suite unitaria no requiere dispositivo ni emulador.

## Instalación

Desde la carpeta `ListaTareasApp`:

```bash
npm ci
```

No se necesita un archivo `.env` para ejecutar la app. La configuración de Expo y los permisos están en `app.json`.

## Configuración

`app.json` define el nombre, los recursos y los plugins de SQLite, SecureStore, cámara/galería y ubicación. Los permisos de fotos, cámara y ubicación se solicitan según la acción; ubicación y fotografía son opcionales. No hay claves de API que configurar para la importación de demostración.

## Ejecución

```bash
npm start
```

Expo CLI muestra las opciones para abrir la aplicación en un entorno compatible. También están disponibles:

```bash
npm run android
npm run ios
npm run web
```

Estos comandos inician el flujo correspondiente de Expo. La validación de esta entrega no incluyó pruebas funcionales en Android ni emuladores.

## Funcionalidades

- Registro, inicio y cierre de sesión local.
- Crear, consultar, editar y eliminar tareas; búsqueda y filtros por prioridad.
- Aislamiento de tareas y cola de operaciones por propietario.
- Capturar una fotografía con la cámara o elegirla de la galería. Las imágenes seleccionadas se copian al almacenamiento de documentos privado de la aplicación.
- Capturar coordenadas GPS al crear una tarea cuando el usuario concede permiso y los servicios de ubicación están activos. La tarea se puede guardar sin ubicación.
- Importar tareas desde JSONPlaceholder y evitar importar dos veces el mismo ID para una cuenta.
- Guardar localmente operaciones CREATE, UPDATE y DELETE, con reintentos para un backend que admita escrituras persistentes.

## Persistencia SQLite

La aplicación usa una única base `lista-tareas.db`, creada y migrada por `src/storage/tareas.js`. Guarda cuentas, tareas y operaciones pendientes. Las consultas de tareas y cola se limitan al usuario activo; la migración conserva filas anteriores y las asigna a la primera cuenta creada.

## Autenticación local y sesiones

Las cuentas se almacenan en el dispositivo. La contraseña no se guarda en texto plano: se deriva con PBKDF2-HMAC-SHA-256, salt individual y 600 000 iteraciones. SecureStore contiene el identificador y la versión de la sesión, no la contraseña. No hay proveedor de identidad ni autenticación remota.

## Cámara, fotografías y GPS

Los permisos de cámara, galería y ubicación se solicitan cuando se necesitan. Rechazar permisos opcionales no bloquea el uso general de la app; las tareas se pueden crear sin foto o sin coordenadas. Las fotografías se guardan en una carpeta separada por usuario y su URI local se referencia desde SQLite.

## API REST y cola offline

La importación consulta `https://jsonplaceholder.typicode.com/todos`. JSONPlaceholder es una API de demostración: sus escrituras no son persistentes. La configuración actual solo importa datos; no se informa al usuario que CREATE, UPDATE o DELETE se hayan guardado en ese servicio. Las operaciones permanecen en SQLite hasta conectar un backend persistente mediante el adaptador preparado en `src/services/taskApi.js`.

## Pruebas automatizadas

```bash
npm test
npm test -- --runInBand
npm test -- --coverage --runInBand
```

Jest cubre lógica de autenticación, almacenamiento y aislamiento SQLite, migración, importación/sincronización, fotografías y GPS. Los módulos nativos se controlan con mocks; las consultas SQL, transacciones y triggers de almacenamiento se ejecutan sobre SQLite en memoria mediante `node:sqlite`. Esto no prueba el puente nativo de Expo ni sustituye una validación funcional en un dispositivo.

El reporte se genera en `coverage/`, carpeta excluida de Git.

## Estructura

```text
ListaTareasApp/
├── App.js
├── App.styles.js
├── app.json
├── index.js
├── jest.config.js
├── package.json
├── package-lock.json
├── assets/
├── __tests__/
│   ├── support/
│   └── *.test.js
└── src/
    ├── components/
    ├── constants/
    ├── services/
    └── storage/
```

## Limitaciones conocidas

- La autenticación es local y no sincroniza cuentas entre dispositivos.
- Las tareas SQLite y fotografías locales no tienen cifrado adicional. SecureStore protege el dato de sesión guardado, pero no cifra la base de datos ni las imágenes.
- JSONPlaceholder solo sirve para importar datos de demostración y no conserva escrituras.
- La cola offline requiere un backend persistente compatible para enviar operaciones; con la API actual, las escrituras siguen pendientes localmente.
- No se han realizado pruebas funcionales en Android ni en emuladores. Los mocks no verifican los permisos ni los módulos nativos en hardware.
- No existe una suite de pruebas de interfaz para `App.js` y sus componentes.
