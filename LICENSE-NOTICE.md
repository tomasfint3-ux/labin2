# Avisos de Licencia — "ENTRE LA NADA Y EL TODO"

## 1. Modelo Base Estilizado de Sofía (`sofia-stylized`)
- **Origen:** Generado proceduralmente en el propio proyecto (`src/characters/createSofiaProceduralBase.ts` y script complementario `scripts/blender/create_sofia_base.py`).
- **Licencia:** Propiedad del proyecto (**uso comercial y modificación libres**).
- **Sin dependencias externas:** Geometría, esqueletos, morph targets y texturas 2D generadas en código.

## 2. Ruta de Producción con VRoid Studio (Opcional / Definitiva)
Si se exporta un `.vrm` propio desde **VRoid Studio**:
- Conforme a los términos de uso de VRoid Studio / pixiv Inc., los personajes creados por el usuario con los elementos base oficiales **pueden utilizarse en juegos comerciales y no comerciales sin pagar regalías ni licencia adicional**, y pueden exportarse y editarse en software de terceros (como Blender) siempre que se respeten las restricciones de cada preset/textura individual y no se redistribuyan las plantillas originales aisladas.
- Si se añaden prendas o peinados de terceros (p. ej. de BOOTH), verificar y registrar la licencia específica de cada ítem en este archivo antes de publicar.

## 3. Modelos Temporales (NO usar en la build final sin revisión legal)
| Archivo | Origen / Metadata | Estado para publicación |
| :--- | :--- | :--- |
| `public/models/female-specops/source/olgapose1.fbx` (y proxy modificado `src/characters/buildSofiaFromOlgaProxy.ts`) | Sin archivo de licencia ni autor verificable en el `.zip` (`Creator: Cinema 4D R21`, `Author: ""`). | **Válido como proxy personal / regalo romántico en `lab_3d`.** Para la **versión comercial**, reemplazar `body_base` por una malla con licencia limpia (VRoid propio o CC0) reutilizando el armature de 81 huesos, los nombres de shape keys y la arquitectura modular creada aquí. |
| `public/models/earthen_tree_mother.glb` | `SculptCuteness` — `SKETCHFAB Standard` (`https://sketchfab.com/licenses`). | Referencia/prueba de retarget GLB; sujeto a términos de Sketchfab Standard. |
| `public/animations/ninja_idle.fbx`, `walking.fbx` | Clips de animación humanoide de prueba. | Verificar licencia de origen antes de empaquetar en release final. |
