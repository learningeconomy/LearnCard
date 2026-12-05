/* tslint:disable */
/* eslint-disable */
export function prepareIssuePresentation(presentation: string, linked_data_proof_options: string, public_key: string): Promise<any>;
export function createJwe(cleartext: string, recipients: string[]): Promise<any>;
export function deriveXWingKeyFromBytes(bytes: Uint8Array): string;
export function didToVerificationMethod(did: string): Promise<any>;
export function issuePresentation(presentation: string, proof_options: string, key: string, context_map: string): Promise<any>;
export function contextLoader(url: string): Promise<any>;
export function keyToDID(method_pattern: string, jwk: string): string;
export function completeIssueCredential(credential: string, preparation: string, signature: string): Promise<any>;
export function generateSecp256k1Key(): string;
export function keyToVerificationMethod(method_pattern: string, jwk: string): Promise<any>;
export function deriveXWingKeyFromJwk(jwk_json: string): string;
export function createJweForKeys(cleartext: string, recipient_keys_json: string, recipient_dids: string[], exact: boolean): Promise<any>;
export function getVersion(): string;
export function generateEd25519KeyFromBytes(bytes: Uint8Array): string;
export function DIDAuth(holder: string, linked_data_proof_options: string, key: string, context_map: string): Promise<any>;
export function JWKFromTezos(tz: string): Promise<any>;
export function completeIssuePresentation(presentation: string, preparation: string, signature: string): Promise<any>;
export function decryptJwe(jwe: string, jwks: string[]): Promise<any>;
export function createDagJweForKeys(cleartext: any, recipient_keys_json: string, recipient_dids: string[], exact: boolean): Promise<any>;
export function createJweExact(cleartext: string, recipients: string[]): Promise<any>;
export function generateEd25519Key(): string;
export function resolveDID(did: string, input_metadata: string): Promise<any>;
export function issueCredential(credential: string, proof_options: string, key: string, context_map: string): Promise<any>;
export function verifyPresentation(vp: string, proof_options: string, context_map: string): Promise<any>;
export function generateSecp256k1KeyFromBytes(bytes: Uint8Array): string;
export function createDagJweExact(cleartext: any, recipients: string[]): Promise<any>;
export function createDagJwe(cleartext: any, recipients: string[]): Promise<any>;
export function verifyCredential(vc: string, proof_options: string, context_map: string): Promise<any>;
export function didResolver(did: string, input_metadata: string): Promise<any>;
export function decryptDagJwe(jwe: string, jwks: string[]): Promise<any>;
export function clearCache(): Promise<any>;
export function prepareIssueCredential(credential: string, linked_data_proof_options: string, public_key: string): Promise<any>;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly DIDAuth: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => number;
  readonly JWKFromTezos: (a: number, b: number) => number;
  readonly clearCache: () => number;
  readonly completeIssueCredential: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  readonly completeIssuePresentation: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  readonly contextLoader: (a: number, b: number) => number;
  readonly createDagJwe: (a: number, b: number, c: number) => number;
  readonly createDagJweExact: (a: number, b: number, c: number) => number;
  readonly createDagJweForKeys: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  readonly createJwe: (a: number, b: number, c: number, d: number) => number;
  readonly createJweExact: (a: number, b: number, c: number, d: number) => number;
  readonly createJweForKeys: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
  readonly decryptDagJwe: (a: number, b: number, c: number, d: number) => number;
  readonly decryptJwe: (a: number, b: number, c: number, d: number) => number;
  readonly deriveXWingKeyFromBytes: (a: number, b: number, c: number) => void;
  readonly deriveXWingKeyFromJwk: (a: number, b: number, c: number) => void;
  readonly didResolver: (a: number, b: number, c: number, d: number) => number;
  readonly didToVerificationMethod: (a: number, b: number) => number;
  readonly generateEd25519Key: (a: number) => void;
  readonly generateEd25519KeyFromBytes: (a: number, b: number, c: number) => void;
  readonly generateSecp256k1Key: (a: number) => void;
  readonly generateSecp256k1KeyFromBytes: (a: number, b: number, c: number) => void;
  readonly getVersion: (a: number) => void;
  readonly issueCredential: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => number;
  readonly issuePresentation: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => number;
  readonly keyToDID: (a: number, b: number, c: number, d: number, e: number) => void;
  readonly keyToVerificationMethod: (a: number, b: number, c: number, d: number) => number;
  readonly prepareIssueCredential: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  readonly prepareIssuePresentation: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  readonly resolveDID: (a: number, b: number, c: number, d: number) => number;
  readonly verifyCredential: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  readonly verifyPresentation: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  readonly didkit_error_code: () => number;
  readonly didkit_error_message: () => number;
  readonly __wbindgen_export_0: (a: number, b: number) => number;
  readonly __wbindgen_export_1: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_export_2: (a: number) => void;
  readonly __wbindgen_export_3: WebAssembly.Table;
  readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
  readonly __wbindgen_export_4: (a: number, b: number, c: number) => void;
  readonly __wbindgen_export_5: (a: number, b: number, c: number) => void;
  readonly __wbindgen_export_6: (a: number, b: number) => void;
  readonly __wbindgen_export_7: (a: number, b: number, c: number, d: number) => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
