import * as THREE from 'three';

/**
 * Film response of a daylight photograph: highlights roll off without burning, strong colours lose saturation as they
 * brighten, and shadows keep detail with a slightly cool cast. Runs in every material, so it needs no extra pass.
 */
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  /vec3 CustomToneMapping\(\s*vec3 color\s*\)\s*\{\s*return color;\s*\}/,
  `vec3 CustomToneMapping( vec3 color ) {
	vec3 c = AgXToneMapping( color );
	// Contrast around middle grey, in display space
	vec3 d = pow( max( c, 0.0 ), vec3( 1.0 / 2.2 ) );
	d = mix( d, d * d * ( 3.0 - 2.0 * d ), 0.42 );
	float l = dot( d, vec3( 0.2126, 0.7152, 0.0722 ) );
	d = max( vec3( 0.0 ), mix( vec3( l ), d, 1.2 ) );
	d += ( vec3( -0.006, 0.0, 0.008 ) * ( 1.0 - l ) + vec3( 0.008, 0.003, -0.008 ) * l ) * l * 3.0;
	return pow( clamp( d, 0.0, 1.0 ), vec3( 2.2 ) );
}`
);
if (!THREE.ShaderChunk.tonemapping_pars_fragment.includes('middle grey')) throw new Error('tone curve not installed');
export const TONE = THREE.CustomToneMapping;
