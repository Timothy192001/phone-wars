// One-off asset step: public/models/ak47.glb -> public/models/arms.glb
// Drops the old weapon mesh + its textures but keeps the skinned arms, every bone and all animations,
// because src/weaponparts.js attaches the new weapon parts to the gun / slider / trigger / magazine bones.
// Run: node tools/strip-weapon.mjs
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read('public/models/ak47.glb');
for (const n of doc.getRoot().listNodes()) if (n.getName() === 'SMDImport') n.dispose();
await doc.transform(prune({ propertyTypes: ['Mesh', 'Primitive', 'Material', 'Texture', 'Accessor', 'Skin'], keepLeaves: true }));
await io.write('public/models/arms.glb', doc);
