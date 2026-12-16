# Photo-only garment fitting: implemented scope

Working branch: `fix/tryon-surface-tabs`. Input choice: garment photographs only. No prepared 3D assets are required. Nothing has been pushed by this update package.

The live workflow now separates original photo color, an editable alpha cutout, and semantic region labels. Corrected alpha is authoritative: automatic edge cleanup, component removal, morphology and inferred neckline cuts do not override it. Pale trim, openings, detached details and translucent boundaries can be retained without being forced into a torso/sleeve color label. Final alpha is capped by original source alpha rather than multiplied repeatedly, so reopening the editor does not progressively fade translucent fabric.

The new Custom silhouette category uses two calibrated source points and shoulder or waist/hip body targets. It preserves source proportions at width/ease and length 1, follows translation/scale/in-plane roll, and does not invent sleeves, a neckline, trouser legs or hidden fabric. The existing top/dress/skirt/trouser fitters remain available when those articulation assumptions apply. Custom mode is a proportional placement fallback, not a replacement for realistic cloth deformation.

Native garment color and edited alpha are retained up to a 4096px longest side; the analysis mask remains capped at 1024px. Camera/source capture and preview output remain capped at 3840px subject to device and GPU support. Upsampling does not recover missing camera or source detail. The original still-photo branch integration remains in the Photo tab; these new editor and custom controls are in the Live tab, which also accepts a person photo or video.

Automatic background segmentation and body foreground masks can still be wrong. Photographs containing a model, overlapping garments, fur/lace, extreme poses, hidden joints and side/back views require correction or are outside a dependable front-view preview. This implementation does not reconstruct sewing patterns, material parameters, hidden surfaces or dense body depth. It cannot promise physical fit, realistic new folds, exact collar wrap or universal accurate results from one photograph.

Use a representative garment/person dataset and human visual review before making broad quality claims. The automated coverage here establishes mask preservation, numerical placement and workflow regressions, not photorealism across all garments or people. Read [PHOTO_WORKFLOW.md](PHOTO_WORKFLOW.md) for installation and use.
