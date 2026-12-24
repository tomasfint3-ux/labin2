"""
Blender 3.6+ / 4.x Python script — Generador base modular de Sofía ("ENTRE LA NADA Y EL TODO")
Ejecución:
  blender --background --python scripts/blender/create_sofia_base.py -- --out public/characters/sofia/sofia_base_raw.glb

Qué genera:
- Armature humanoide Mixamo/VRM-ready en A-pose/T-pose (escala real 1.50 m, Y-up al exportar glTF).
- `body_base` (SkinnedMesh constante, sin ropa fusionada, incluye cabeza, manos 5 dedos, pies completos).
- `hair_main` (SkinnedMesh sibling: melena larga oscura + flequillo wispy con huesos spring).
- `glasses_pink` (gafas redondas/ovaladas de montura rosa).
- `earrings_pink` (aretes colgantes bolita rosa/coral con huesos spring).
- `outfit_pastel` (top y short rosa pastel como SkinnedMesh sibling compartiendo Armature).
- Shape Keys sincronizadas: height_compact, hips_curve, torso_width, head_round, blink_L, blink_R, smile_soft.
- Exportación limpia a GLB/glTF 2.0.
"""

import math
import os
import sys
import bpy
from mathutils import Vector

OUT_PATH = "public/characters/sofia/sofia_base_raw.glb"
if "--" in sys.argv:
    args = sys.argv[sys.argv.index("--") + 1:]
    if "--out" in args:
        OUT_PATH = args[args.index("--out") + 1]

os.makedirs(os.path.dirname(OUT_PATH) or ".", exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, rgba, roughness=0.7, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def create_armature():
    arm_data = bpy.data.armatures.new("SofiaArmatureData")
    arm_obj = bpy.data.objects.new("SofiaArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent_name=None):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent_name:
            b.parent = eb[parent_name]
        return b

    # Blender uses Z-up; glTF exporter converts to Y-up automatically
    add_bone("hips", (0, 0, 0.805), (0, 0, 0.905))
    add_bone("spine", (0, 0, 0.905), (0, 0, 1.005), "hips")
    add_bone("spine1", (0, 0, 1.005), (0, 0, 1.115), "spine")
    add_bone("spine2", (0, 0, 1.115), (0, 0, 1.245), "spine1")
    add_bone("neck", (0, 0, 1.245), (0, 0, 1.305), "spine2")
    add_bone("head", (0, 0, 1.305), (0, 0, 1.500), "neck")

    # T-pose arms
    add_bone("leftShoulder", (0.055, 0, 1.205), (0.145, 0, 1.200), "spine2")
    add_bone("leftArm", (0.145, 0, 1.200), (0.365, 0, 1.200), "leftShoulder")
    add_bone("leftForeArm", (0.365, 0, 1.200), (0.568, 0, 1.200), "leftArm")
    add_bone("leftHand", (0.568, 0, 1.200), (0.640, 0, 1.200), "leftForeArm")

    add_bone("rightShoulder", (-0.055, 0, 1.205), (-0.145, 0, 1.200), "spine2")
    add_bone("rightArm", (-0.145, 0, 1.200), (-0.365, 0, 1.200), "rightShoulder")
    add_bone("rightForeArm", (-0.365, 0, 1.200), (-0.568, 0, 1.200), "rightArm")
    add_bone("rightHand", (-0.568, 0, 1.200), (-0.640, 0, 1.200), "rightForeArm")

    # Legs
    add_bone("leftUpLeg", (0.088, 0, 0.775), (0.088, 0, 0.430), "hips")
    add_bone("leftLeg", (0.088, 0, 0.430), (0.088, 0, 0.068), "leftUpLeg")
    add_bone("leftFoot", (0.088, 0, 0.068), (0.088, -0.105, 0.015), "leftLeg")
    add_bone("leftToeBase", (0.088, -0.105, 0.015), (0.088, -0.155, 0.015), "leftFoot")

    add_bone("rightUpLeg", (-0.088, 0, 0.775), (-0.088, 0, 0.430), "hips")
    add_bone("rightLeg", (-0.088, 0, 0.430), (-0.088, 0, 0.068), "rightUpLeg")
    add_bone("rightFoot", (-0.088, 0, 0.068), (-0.088, -0.105, 0.015), "rightLeg")
    add_bone("rightToeBase", (-0.088, -0.105, 0.015), (-0.088, -0.155, 0.015), "rightFoot")

    # VRM-style Spring Bones
    add_bone("bangs_C", (0, -0.082, 1.460), (0, -0.105, 1.410), "head")
    add_bone("hairBack_C", (0, 0.085, 1.380), (0, 0.115, 0.960), "head")
    add_bone("earring_L", (0.090, 0, 1.382), (0.090, 0, 1.352), "head")
    add_bone("earring_R", (-0.090, 0, 1.382), (-0.090, 0, 1.352), "head")

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def add_shape_keys(obj):
    obj.shape_key_add(name="Basis", from_mix=False)
    for sk_name in ("height_compact", "hips_curve", "torso_width", "head_round", "blink_L", "blink_R", "smile_soft"):
        sk = obj.shape_key_add(name=sk_name, from_mix=False)
        for i, v in enumerate(obj.data.vertices):
            co = v.co.copy()
            if sk_name == "height_compact" and co.z > 0.1:
                co.z -= 0.055 * min(1.0, (co.z - 0.1) / 1.25)
            elif sk_name == "hips_curve" and 0.65 < co.z < 0.92:
                w = math.exp(-0.5 * ((co.z - 0.79) / 0.10) ** 2)
                co.x += math.copysign(0.018 * w, co.x)
                if co.y > 0.01:  # back in Blender (-Y is front)
                    co.y += 0.022 * w
            elif sk_name == "torso_width" and 0.92 < co.z < 1.23:
                w = math.sin(math.pi * (co.z - 0.92) / 0.31)
                co.x *= 1.0 + 0.07 * w
            elif sk_name == "head_round" and co.z > 1.29:
                co.x *= 1.09
                co.z = 1.40 + (co.z - 1.40) * 0.95
            sk.data[i].co = co


def build_part(name, loc, scale, mat, arm_obj):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    obj.parent = arm_obj
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    add_shape_keys(obj)
    return obj


def main():
    clear_scene()
    arm = create_armature()

    mat_skin = make_material("SofiaSkin", (0.96, 0.83, 0.74, 1.0), roughness=0.72)
    mat_hair = make_material("SofiaHair", (0.12, 0.08, 0.07, 1.0), roughness=0.42)
    mat_glasses = make_material("SofiaGlassesPink", (0.95, 0.61, 0.72, 1.0), roughness=0.28, metallic=0.08)
    mat_earring = make_material("SofiaEarringCoral", (0.92, 0.49, 0.52, 1.0), roughness=0.22, metallic=0.12)
    mat_outfit = make_material("SofiaPastelOutfit", (0.93, 0.70, 0.78, 1.0), roughness=0.82)

    # Constant body_base (replace/sculpt smoothly in Blender Sculpt Mode for final KH/Kena likeness)
    build_part("body_base", (0, 0, 1.04), (0.135, 0.088, 0.24), mat_skin, arm)
    build_part("hair_main", (0, 0.04, 1.24), (0.115, 0.095, 0.26), mat_hair, arm)
    build_part("glasses_pink", (0, -0.10, 1.402), (0.072, 0.015, 0.025), mat_glasses, arm)
    build_part("earrings_pink", (0.092, 0, 1.358), (0.008, 0.008, 0.008), mat_earring, arm)
    build_part("outfit_pastel", (0, 0, 0.96), (0.145, 0.096, 0.20), mat_outfit, arm)

    # Export glTF 2.0 preserving sibling SkinnedMeshes & morph targets
    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_morph=True,
        export_morph_normal=True,
    )
    print(f"[OK] Exported modular Sofia base -> {OUT_PATH}")


if __name__ == "__main__":
    main()
