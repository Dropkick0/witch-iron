# Independent Injury Registry Mismatch Report

Generated before registry content changes by:

```powershell
npx tsx packages/rules/scripts/audit-injury-registry.ts
```

The fixture is an independent transcription of the supplied Witch Iron Injury and Advanced Surgery tables. It expands to 270 entries without importing the implementation registry. The reviewed pre-correction comparison found **53 mismatched entries**. Symmetric entries are listed separately because side is mechanically significant.

| Target and rank | Book value | Implemented value | Required correction |
|---|---|---|---|
| `head.nose` 6 | Bent & Broken Nose; Nasal Realignment 2; Permanent; Clean Up 1; Trench Bite | Bent & Broken; generic Surgery 6 | Restore full label and mapped Surgery plan. |
| `head.nose` 8 | Mangled Nose; Nasal Reconstruction 4; Permanent; Close Up 2; Corpseblight | Mangled; generic Surgery 8 | Restore full label and mapped Surgery plan. |
| `head.jaw` 7 | Broken Jaw; Jawbone Setting 2; Permanent; Clean Up 1; Trench Bite | Generic Surgery 7 | Use mapped Surgery plan. |
| `head.jaw` 9 | Detached Jaw; temporarily missing/lost Jaw; Jawbone Reattachment 4; Permanent; Clean Up 2; Corpseblight | Detached; permanently missing Jaw; generic Surgery 9 | Restore label, reversible pre-failure anatomy, and mapped Surgery plan. |
| `head.ear.left` 5 | Tinnitus; Ear Canal Clearance 2; Permanent; Clean Up 1; Trench Bite | Generic Surgery 5 | Use mapped Surgery plan. |
| `head.ear.left` 9 | Hearing Loss; Inner Ear Repair 4; Permanent; Clean Up 2; Corpseblight | Generic Surgery 9 | Use mapped Surgery plan. |
| `head.ear.right` 5 | Tinnitus; Ear Canal Clearance 2; Permanent; Clean Up 1; Trench Bite | Generic Surgery 5 | Use mapped Surgery plan. |
| `head.ear.right` 9 | Hearing Loss; Inner Ear Repair 4; Permanent; Clean Up 2; Corpseblight | Generic Surgery 9 | Use mapped Surgery plan. |
| `head.neck` 7 | Larynx Shut; Airway Clearance 2; Fatal; Close Up 1; Trench Bite | Generic Surgery 7 | Use mapped Surgery plan. |
| `head.neck` 9 | Broken Neck; Cervical Alignment 4; Fatal; Clean Up 2; Corpseblight | Generic Surgery 9 | Use mapped Surgery plan. |
| `head.skull` 8 | Brain Damage; Brain Pressure Relief 6; Fatal; Clean Up 3; Consumption | Generic Surgery 8 | Use mapped Surgery plan. |
| `head.skull` 9 | Skull Fracture; Skull Mending 6; Fatal; Close Up 3; Consumption | Generic Surgery 9 | Use mapped Surgery plan. |
| `torso.shoulder.left` 8 | Shattered Shoulder; Shoulder Reconstruction 4; Permanent; Close Up 2; Corpseblight | Shattered; generic Surgery 8 | Restore full label and mapped Surgery plan. |
| `torso.shoulder.right` 8 | Shattered Shoulder; Shoulder Reconstruction 4; Permanent; Close Up 2; Corpseblight | Shattered; generic Surgery 8 | Restore full label and mapped Surgery plan. |
| `torso.pelvis` 9 | Shattered Pelvis; Pelvic Bone Mending 6; Permanent; Close Up 3; Consumption | Shattered; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `torso.ribCage` 9 | Severed Spine; Spinal Stabilization 6; Fatal; Close Up 3; Consumption | Generic Surgery 9 | Use mapped Surgery plan. |
| `torso.guts` 6 | Ripped Abs; Abdominal Stitching 2; Permanent; Close Up 1; Trench Bite | Generic Medical Aid 3 | Use the Advanced Surgery mapping supplied for this Injury. |
| `arm.hand.left` 9 | Mangled Hand; Hand Rebuilding 2; Permanent; Close Up 1; Trench Bite | Mangled; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `arm.forearm.left` 9 | Rent Forearm; Forearm Bone Setting 4; Permanent; Clean Up 2; Corpseblight | Rent; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `arm.upperArm.left` 9 | Maimed Arm; Total Arm Reconstruction 6; Permanent; Close Up 3; Consumption | Maimed; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `arm.hand.right` 9 | Mangled Hand; Hand Rebuilding 2; Permanent; Close Up 1; Trench Bite | Mangled; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `arm.forearm.right` 9 | Rent Forearm; Forearm Bone Setting 4; Permanent; Clean Up 2; Corpseblight | Rent; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `arm.upperArm.right` 9 | Maimed Arm; Total Arm Reconstruction 6; Permanent; Close Up 3; Consumption | Maimed; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `leg.foot.left` 1 | Source row omitted/unresolved | Inferred Bruised; Pain 1 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.foot.left` 4 | Source row omitted/unresolved | Inferred Nerve Struck; Pain 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.foot.left` 5 | Source row omitted/unresolved | Inferred Hairline Fracture; Trauma 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.foot.left` 6 | Source row omitted/unresolved | Inferred Transfixed; Pain 1; Bleed 1 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.shin.left` 1 | Source row omitted/unresolved | Inferred Bruised; Pain 1 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.shin.left` 4 | Source row omitted/unresolved | Inferred Nerve Struck; Pain 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.shin.left` 5 | Source row omitted/unresolved | Inferred Hairline Fracture; Trauma 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.shin.left` 6 | Source row omitted/unresolved | Inferred Transfixed; Pain 1; Bleed 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.thigh.left` 1 | Source row omitted/unresolved | Inferred Bruised; Pain 1 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.thigh.left` 4 | Source row omitted/unresolved | Inferred Nerve Struck; Pain 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.thigh.left` 5 | Source row omitted/unresolved | Inferred Hairline Fracture; Trauma 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.thigh.left` 6 | Source row omitted/unresolved | Inferred Transfixed; Pain 1; Bleed 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.foot.right` 1 | Source row omitted/unresolved | Inferred Bruised; Pain 1 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.foot.right` 4 | Source row omitted/unresolved | Inferred Nerve Struck; Pain 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.foot.right` 5 | Source row omitted/unresolved | Inferred Hairline Fracture; Trauma 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.foot.right` 6 | Source row omitted/unresolved | Inferred Transfixed; Pain 1; Bleed 1 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.shin.right` 1 | Source row omitted/unresolved | Inferred Bruised; Pain 1 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.shin.right` 4 | Source row omitted/unresolved | Inferred Nerve Struck; Pain 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.shin.right` 5 | Source row omitted/unresolved | Inferred Hairline Fracture; Trauma 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.shin.right` 6 | Source row omitted/unresolved | Inferred Transfixed; Pain 1; Bleed 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.thigh.right` 1 | Source row omitted/unresolved | Inferred Bruised; Pain 1 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.thigh.right` 4 | Source row omitted/unresolved | Inferred Nerve Struck; Pain 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.thigh.right` 5 | Source row omitted/unresolved | Inferred Hairline Fracture; Trauma 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.thigh.right` 6 | Source row omitted/unresolved | Inferred Transfixed; Pain 1; Bleed 2 | Remove the inferred arm row and fail closed as unresolved. |
| `leg.foot.left` 9 | Mangled Foot; Foot Rebuilding 2; Permanent; Close Up 1; Trench Bite | Mangled; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `leg.shin.left` 9 | Mutilated Shin; Shin Bone Setting 4; Permanent; Clean Up 2; Corpseblight | Mutilated; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `leg.thigh.left` 9 | Maimed Thigh; Total Leg Reconstruction 6; Permanent; Close Up 3; Consumption | Maimed; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `leg.foot.right` 9 | Mangled Foot; Foot Rebuilding 2; Permanent; Close Up 1; Trench Bite | Mangled; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `leg.shin.right` 9 | Mutilated Shin; Shin Bone Setting 4; Permanent; Clean Up 2; Corpseblight | Mutilated; generic Surgery 9 | Restore full label and mapped Surgery plan. |
| `leg.thigh.right` 9 | Maimed Thigh; Total Leg Reconstruction 6; Permanent; Close Up 3; Consumption | Maimed; generic Surgery 9 | Restore full label and mapped Surgery plan. |

## Confirmed matches of special concern

- The fixture and implementation agree that Hearing Loss is Deaf 4 and Severe Eye Injury is Blind 4 in the supplied updated excerpt.
- Units digit `0` maps to table position `10`; each target preserves its explicit units range.
- Missing Teeth uses one persistent `1d10` tooth-loss roll.
- Cut/Hacked use one sided `1d4` finger/toe-loss roll.
- Rated Conditions, statuses, immediate instructions, mortal outcomes, anatomy changes, and quantity losses remain distinct fixture fields.
