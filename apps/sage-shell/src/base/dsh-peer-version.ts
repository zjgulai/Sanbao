/** The single runtime home of the base dsh peer version. The installation truth lives in
 *  apps/sage-shell/package.json (`@deepseek-ai/dsh-*` exact pins); this constant is the
 *  compiled mirror, verified equal by the `base-version-single-source` gate. Every layer
 *  may import base/, which is why the constant lives here and not in profile/. */
export const SAGE_DSH_PEER_VERSION = '0.2.2-rc.5'
