#![deny(clippy::all)]
use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::collections::HashMap;

use once_cell::sync::Lazy;
use tokio::runtime::Runtime;

// Multi-threaded runtime with 1 worker thread - handles Node.js shutdown gracefully
// (current_thread runtime causes segfaults on process exit)
static RUNTIME: Lazy<Runtime> = Lazy::new(|| {
    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()
        .expect("Failed to create Tokio runtime")
});

// Helper to run async code synchronously
fn block_on<F: std::future::Future>(f: F) -> F::Output {
    RUNTIME.block_on(f)
}

use didkit::{
    get_verification_method, DIDWeb, JWTOrLDPOptions, LinkedDataProofOptions, ProofFormat,
    ResolutionResult, Source, VerifiableCredential, VerifiablePresentation, DID_METHODS, JWK,
};
use ssi::jsonld::ContextLoader;

mod dag;
mod jwe;

use dag::{decode_cleartext, prepare_cleartext};
use jwe::{JweDecryptError, RecipientKey, JWE};

// Key generation

#[napi]
pub fn generate_ed25519_key_from_bytes(bytes: Buffer) -> Result<String> {
    let jwk = JWK::generate_ed25519_from_bytes(&bytes)
        .map_err(|e| Error::from_reason(format!("didkit: {}", e)))?;
    let jwk_json =
        serde_json::to_string(&jwk).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    Ok(jwk_json)
}

#[napi]
pub fn generate_secp256k1_key_from_bytes(bytes: Buffer) -> Result<String> {
    let jwk = JWK::generate_secp256k1_from_bytes(&bytes)
        .map_err(|e| Error::from_reason(format!("didkit: {}", e)))?;
    let jwk_json =
        serde_json::to_string(&jwk).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    Ok(jwk_json)
}

#[napi(js_name = "deriveXWingKeyFromBytes")]
pub fn derive_xwing_key_from_bytes(bytes: Buffer) -> Result<String> {
    let jwk = jwe::derive_xwing_jwk_from_seed(&bytes)
        .map_err(|e| Error::from_reason(format!("didkit: {}", e)))?;
    let jwk_json =
        serde_json::to_string(&jwk).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    Ok(jwk_json)
}

#[napi(js_name = "deriveXWingKeyFromJwk")]
pub fn derive_xwing_key_from_jwk(jwk_json: String) -> Result<String> {
    let jwk: JWK =
        serde_json::from_str(&jwk_json).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let derived = jwe::derive_xwing_jwk_from_jwk(&jwk)
        .map_err(|e| Error::from_reason(format!("didkit: {}", e)))?;
    let derived_json =
        serde_json::to_string(&derived).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    Ok(derived_json)
}

// DID operations

#[napi]
pub fn key_to_did(method_pattern: String, jwk_json: String) -> Result<String> {
    let jwk: JWK =
        serde_json::from_str(&jwk_json).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let did = DID_METHODS
        .generate(&Source::KeyAndPattern(&jwk, &method_pattern))
        .ok_or_else(|| Error::from_reason("Unable to generate DID".to_string()))?;
    Ok(did)
}

#[napi]
pub async fn key_to_verification_method(
    method_pattern: String,
    jwk_json: String,
) -> Result<String> {
    let jwk: JWK =
        serde_json::from_str(&jwk_json).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let did = DID_METHODS
        .generate(&Source::KeyAndPattern(&jwk, &method_pattern))
        .ok_or_else(|| Error::from_reason("Unable to generate DID".to_string()))?;
    let did_resolver = DID_METHODS.to_resolver();
    let vm = get_verification_method(&did, did_resolver)
        .await
        .ok_or_else(|| Error::from_reason("Unable to get verification method".to_string()))?;
    Ok(vm)
}

#[napi]
pub async fn did_to_verification_method(did: String) -> Result<String> {
    let did_resolver = DID_METHODS.to_resolver();
    let vm = get_verification_method(&did, did_resolver)
        .await
        .ok_or_else(|| Error::from_reason("Unable to get verification method".to_string()))?;
    Ok(vm)
}

#[napi]
pub async fn resolve_did(did: String, input_metadata: String) -> Result<String> {
    let input_meta: ssi::did_resolve::ResolutionInputMetadata =
        serde_json::from_str(&input_metadata)
            .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let (res_meta, doc, _) = DID_METHODS.to_resolver().resolve(&did, &input_meta).await;

    if let Some(error) = res_meta.error {
        return Err(Error::from_reason(error));
    }

    if let Some(d) = doc {
        serde_json::to_string(&d).map_err(|e| Error::from_reason(format!("serde: {}", e)))
    } else {
        Err(Error::from_reason("No document resolved".to_string()))
    }
}

#[napi]
pub async fn did_resolver(did: String, input_metadata: String) -> Result<String> {
    let input_meta: ssi::did_resolve::ResolutionInputMetadata =
        serde_json::from_str(&input_metadata)
            .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let (did_resolution_metadata, did_document, did_document_metadata) =
        DID_METHODS.to_resolver().resolve(&did, &input_meta).await;

    let resolution_result = ResolutionResult {
        did_document,
        did_resolution_metadata: Some(did_resolution_metadata),
        did_document_metadata,
        ..Default::default()
    };

    serde_json::to_string(&resolution_result)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))
}

// Credential operations

#[napi]
pub async fn issue_credential(
    credential: String,
    proof_options: String,
    key: String,
    context_map: String,
) -> Result<String> {
    let mut credential = VerifiableCredential::from_json_unsigned(&credential)
        .map_err(|e| Error::from_reason(format!("vc: {}", e)))?;
    let jwk: JWK =
        serde_json::from_str(&key).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let options: JWTOrLDPOptions = serde_json::from_str(&proof_options)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let context_map: HashMap<String, String> = serde_json::from_str(&context_map)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let proof_format = options.proof_format.unwrap_or_default();
    let resolver = DID_METHODS.to_resolver();
    let mut context_loader = ContextLoader::default()
        .with_context_map_from(context_map)
        .map_err(|e| Error::from_reason(format!("context: {}", e)))?;

    let vc_string = match proof_format {
        ProofFormat::JWT => credential
            .generate_jwt(Some(&jwk), &options.ldp_options, resolver)
            .await
            .map_err(|e| Error::from_reason(format!("jwt: {}", e)))?,
        _ => {
            let proof = credential
                .generate_proof(&jwk, &options.ldp_options, resolver, &mut context_loader)
                .await
                .map_err(|e| Error::from_reason(format!("ldp: {}", e)))?;
            credential.add_proof(proof);
            serde_json::to_string(&credential)
                .map_err(|e| Error::from_reason(format!("serde: {}", e)))?
        }
    };

    Ok(vc_string)
}

#[napi]
pub async fn verify_credential(
    credential: String,
    proof_options: String,
    context_map: String,
) -> Result<String> {
    let vc = VerifiableCredential::from_json(&credential)
        .map_err(|e| Error::from_reason(format!("vc: {}", e)))?;
    let options: LinkedDataProofOptions = serde_json::from_str(&proof_options)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let context_map: HashMap<String, String> = serde_json::from_str(&context_map)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let resolver = DID_METHODS.to_resolver();
    let mut context_loader = ContextLoader::default()
        .with_context_map_from(context_map)
        .map_err(|e| Error::from_reason(format!("context: {}", e)))?;

    let result = vc
        .verify(Some(options), resolver, &mut context_loader)
        .await;
    serde_json::to_string(&result).map_err(|e| Error::from_reason(format!("serde: {}", e)))
}

// Presentation operations

#[napi]
pub async fn issue_presentation(
    presentation: String,
    proof_options: String,
    key: String,
    context_map: String,
) -> Result<String> {
    let mut presentation = VerifiablePresentation::from_json_unsigned(&presentation)
        .map_err(|e| Error::from_reason(format!("vp: {}", e)))?;
    let jwk: JWK =
        serde_json::from_str(&key).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let options: JWTOrLDPOptions = serde_json::from_str(&proof_options)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let context_map: HashMap<String, String> = serde_json::from_str(&context_map)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let proof_format = options.proof_format.unwrap_or_default();
    let resolver = DID_METHODS.to_resolver();
    let mut context_loader = ContextLoader::default()
        .with_context_map_from(context_map)
        .map_err(|e| Error::from_reason(format!("context: {}", e)))?;

    let vp_string = match proof_format {
        ProofFormat::JWT => presentation
            .generate_jwt(Some(&jwk), &options.ldp_options, resolver)
            .await
            .map_err(|e| Error::from_reason(format!("jwt: {}", e)))?,
        _ => {
            let proof = presentation
                .generate_proof(&jwk, &options.ldp_options, resolver, &mut context_loader)
                .await
                .map_err(|e| Error::from_reason(format!("ldp: {}", e)))?;
            presentation.add_proof(proof);
            serde_json::to_string(&presentation)
                .map_err(|e| Error::from_reason(format!("serde: {}", e)))?
        }
    };

    Ok(vp_string)
}

#[napi]
pub async fn verify_presentation(
    presentation: String,
    proof_options: String,
    context_map: String,
) -> Result<String> {
    let options: LinkedDataProofOptions = serde_json::from_str(&proof_options)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let context_map: HashMap<String, String> = serde_json::from_str(&context_map)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;
    let resolver = DID_METHODS.to_resolver();
    let mut context_loader = ContextLoader::default()
        .with_context_map_from(context_map)
        .map_err(|e| Error::from_reason(format!("context: {}", e)))?;

    // Check if this is a JWT (starts with "eyJ")
    let result = if presentation.starts_with("eyJ") {
        // Verify JWT presentation
        VerifiablePresentation::verify_jwt(
            &presentation,
            Some(options),
            resolver,
            &mut context_loader,
        )
        .await
    } else {
        // Verify JSON-LD presentation
        let vp = VerifiablePresentation::from_json(&presentation)
            .map_err(|e| Error::from_reason(format!("vp: {}", e)))?;
        vp.verify(Some(options), resolver, &mut context_loader)
            .await
    };

    serde_json::to_string(&result).map_err(|e| Error::from_reason(format!("serde: {}", e)))
}

// Context loading - uses SSI's embedded static contexts (no HTTP)
// Returns the context JSON string for known contexts, or an error for unknown ones.
// HTTP fetching for unknown contexts should be done by DynamicLoaderPlugin in JS if needed.

#[napi]
pub fn context_loader(url: String) -> Result<String> {
    let context = match url.as_str() {
        "https://www.w3.org/2018/credentials/v1" | "https://w3.org/2018/credentials/v1" => {
            ssi_contexts::CREDENTIALS_V1
        }
        "https://www.w3.org/ns/credentials/v2" => ssi_contexts::CREDENTIALS_V2,
        "https://www.w3.org/2018/credentials/examples/v1" => ssi_contexts::CREDENTIALS_EXAMPLES_V1,
        "https://www.w3.org/ns/credentials/examples/v2" => ssi_contexts::CREDENTIALS_EXAMPLES_V2,
        "https://www.w3.org/ns/odrl.jsonld" => ssi_contexts::ODRL,
        "https://schema.org/" => ssi_contexts::SCHEMA_ORG,
        "https://w3id.org/security/v1" => ssi_contexts::SECURITY_V1,
        "https://w3id.org/security/v2" => ssi_contexts::SECURITY_V2,
        "https://www.w3.org/ns/did/v1" | "https://w3.org/ns/did/v1" | "https://w3id.org/did/v1" => {
            ssi_contexts::DID_V1
        }
        "https://w3id.org/did-resolution/v1" => ssi_contexts::DID_RESOLUTION_V1,
        "https://w3id.org/security/suites/secp256k1recovery-2020/v2" => {
            ssi_contexts::W3ID_ESRS2020_V2
        }
        "https://w3c-ccg.github.io/lds-jws2020/contexts/lds-jws2020-v1.json" => {
            ssi_contexts::LDS_JWS2020_V1
        }
        "https://w3id.org/security/suites/jws-2020/v1" => ssi_contexts::W3ID_JWS2020_V1,
        "https://w3id.org/security/suites/ed25519-2020/v1" => ssi_contexts::W3ID_ED2020_V1,
        "https://w3id.org/security/multikey/v1" => ssi_contexts::W3ID_MULTIKEY_V1,
        "https://w3id.org/security/data-integrity/v1" => ssi_contexts::W3ID_DATA_INTEGRITY_V1,
        "https://w3id.org/security/data-integrity/v2" => ssi_contexts::W3ID_DATA_INTEGRITY_V2,
        "https://w3id.org/security/suites/blockchain-2021/v1" => ssi_contexts::BLOCKCHAIN2021_V1,
        "https://w3id.org/citizenship/v1" => ssi_contexts::CITIZENSHIP_V1,
        "https://w3id.org/vaccination/v1" => ssi_contexts::VACCINATION_V1,
        "https://w3id.org/traceability/v1" => ssi_contexts::TRACEABILITY_V1,
        "https://w3id.org/vc-revocation-list-2020/v1" => ssi_contexts::REVOCATION_LIST_2020_V1,
        "https://w3id.org/vc/status-list/2021/v1" | "https://w3id.org/vc/status-list/v1" => {
            ssi_contexts::STATUS_LIST_2021_V1
        }
        "https://w3id.org/security/bbs/v1" => ssi_contexts::BBS_V1,
        "https://identity.foundation/presentation-exchange/submission/v1" => {
            ssi_contexts::PRESENTATION_SUBMISSION_V1
        }
        "https://w3id.org/vdl/v1" => ssi_contexts::VDL_V1,
        "https://w3id.org/wallet/v1" => ssi_contexts::WALLET_V1,
        "https://w3id.org/zcap/v1" => ssi_contexts::ZCAP_V1,
        "https://demo.didkit.dev/2022/cacao-zcap/contexts/v1.json" => ssi_contexts::CACAO_ZCAP_V1,
        "https://w3c-ccg.github.io/vc-ed/plugfest-1-2022/jff-vc-edu-plugfest-1-context.json" => {
            ssi_contexts::JFF_VC_EDU_PLUGFEST_2022
        }
        "https://identity.foundation/.well-known/contexts/did-configuration-v0.0.jsonld" => {
            ssi_contexts::DID_CONFIGURATION_V0_0
        }
        "https://openbadgespec.org/v2/context.json" => ssi_contexts::OBV2,
        "https://purl.imsglobal.org/spec/ob/v3p0/context.json"
        | "https://imsglobal.github.io/openbadges-specification/context.json" => ssi_contexts::OBV3,
        "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.1.json" => ssi_contexts::OBV301,
        "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.2.json" => ssi_contexts::OBV302,
        "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json" => ssi_contexts::OBV303,
        "https://purl.imsglobal.org/spec/ob/v3p0/extensions.json" => ssi_contexts::OBV3_EXTENSIONS,
        "https://purl.imsglobal.org/spec/clr/v2p0/context.json" => ssi_contexts::CLR_V2,
        "https://ctx.learncard.com/boosts/1.0.0.json" => ssi_contexts::LEARNCARD_BOOSTS_V1_0_0,
        "https://ctx.learncard.com/boosts/1.0.1.json" => ssi_contexts::LEARNCARD_BOOSTS_V1_0_1,
        "https://ctx.learncard.com/boosts/1.0.2.json" => ssi_contexts::LEARNCARD_BOOSTS_V1_0_2,
        "https://ctx.learncard.com/boosts/1.0.3.json" => ssi_contexts::LEARNCARD_BOOSTS_V1_0_3,
        "https://ctx.learncard.com/boostIDs/1.0.0.json" => ssi_contexts::LEARNCARD_BOOSTIDS_V1_0_0,
        "https://ctx.learncard.com/delegates/1.0.0.json" => {
            ssi_contexts::LEARNCARD_DELEGATES_V1_0_0
        }
        "https://ctx.learncard.com/qa/1.0.0.json" => ssi_contexts::LEARNCARD_QA_V1_0_0,
        "https://playground.chapi.io/examples/alumni/alumni-v1.json" => ssi_contexts::CHAPI_ALUMNI,
        "https://playground.chapi.io/examples/movieTicket/ticket-v1.json" => {
            ssi_contexts::CHAPI_MOVIE_TICKET
        }
        _ => return Err(Error::from_reason(format!("Unknown context: {}", url))),
    };

    Ok(context.to_string())
}

// JWE encryption/decryption

#[napi]
pub fn create_jwe(cleartext: String, recipients: Vec<String>) -> Result<String> {
    let jwe = block_on(JWE::encrypt(cleartext.as_bytes(), &recipients))
        .map_err(|e| Error::from_reason(format!("jwe: {}", e)))?;

    let jwe_json =
        serde_json::to_string(&jwe).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    Ok(jwe_json)
}

#[napi(js_name = "createJweExact")]
pub fn create_jwe_exact(cleartext: String, recipients: Vec<String>) -> Result<String> {
    let jwe = block_on(JWE::encrypt_exact(cleartext.as_bytes(), &recipients))
        .map_err(|e| Error::from_reason(format!("jwe: {}", e)))?;

    let jwe_json =
        serde_json::to_string(&jwe).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    Ok(jwe_json)
}

#[napi(js_name = "createJweForKeys")]
pub fn create_jwe_for_keys(
    cleartext: String,
    recipient_keys_json: String,
    recipient_dids: Vec<String>,
    exact: bool,
) -> Result<String> {
    let recipient_keys: Vec<RecipientKey> = serde_json::from_str(&recipient_keys_json)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    let jwe = block_on(JWE::encrypt_to_keys_and_dids(
        cleartext.as_bytes(),
        &recipient_keys,
        &recipient_dids,
        exact,
    ))
    .map_err(|e| Error::from_reason(format!("jwe: {}", e)))?;

    let jwe_json =
        serde_json::to_string(&jwe).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    Ok(jwe_json)
}

fn jwe_decrypt_error_code(err: &JweDecryptError) -> &'static str {
    match err {
        JweDecryptError::NoMatchingRecipient => "JWE_NO_MATCHING_RECIPIENT",
        JweDecryptError::ContentAuthFailed => "JWE_CONTENT_AUTH_FAILED",
        JweDecryptError::Malformed(_) => "JWE_MALFORMED",
    }
}

fn throw_jwe_decrypt_error(env: &Env, code: &str, message: &str) -> Result<String> {
    let mut err_obj = env.create_error(Error::from_reason(message.to_string()))?;
    err_obj.set_named_property("name", env.create_string("JweDecryptError")?)?;
    err_obj.set_named_property("code", env.create_string(code)?)?;
    env.throw(err_obj)?;
    Ok(String::new())
}

fn decrypt_jwe_inner(
    jwe: String,
    jwks_json: Vec<String>,
) -> std::result::Result<String, (&'static str, String)> {
    let jwe: JWE = serde_json::from_str(&jwe).map_err(|e| ("JWE_MALFORMED", e.to_string()))?;

    let jwks: Vec<JWK> = jwks_json
        .iter()
        .map(|s| serde_json::from_str(s))
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|e| ("JWE_MALFORMED", e.to_string()))?;

    let cleartext = jwe
        .decrypt(&jwks)
        .map_err(|e| (jwe_decrypt_error_code(&e), e.to_string()))?;

    String::from_utf8(cleartext).map_err(|e| ("JWE_MALFORMED", e.utf8_error().to_string()))
}

#[napi]
pub fn decrypt_jwe(env: Env, jwe: String, jwks_json: Vec<String>) -> Result<String> {
    match decrypt_jwe_inner(jwe, jwks_json) {
        Ok(text) => Ok(text),
        Err((code, message)) => throw_jwe_decrypt_error(&env, code, &message),
    }
}

#[napi]
pub fn create_dag_jwe(cleartext: String, recipients: Vec<String>) -> Result<String> {
    // Parse the cleartext as JSON
    let value: serde_json::Value = serde_json::from_str(&cleartext)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    // Prepare cleartext (encode as CID and pad)
    let prepared =
        prepare_cleartext(&value, None).map_err(|e| Error::from_reason(format!("dag: {}", e)))?;

    let jwe = block_on(JWE::encrypt(&prepared, &recipients))
        .map_err(|e| Error::from_reason(format!("jwe: {}", e)))?;

    let jwe_json =
        serde_json::to_string(&jwe).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    Ok(jwe_json)
}

#[napi(js_name = "createDagJweExact")]
pub fn create_dag_jwe_exact(cleartext: String, recipients: Vec<String>) -> Result<String> {
    let value: serde_json::Value = serde_json::from_str(&cleartext)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    let prepared =
        prepare_cleartext(&value, None).map_err(|e| Error::from_reason(format!("dag: {}", e)))?;

    let jwe = block_on(JWE::encrypt_exact(&prepared, &recipients))
        .map_err(|e| Error::from_reason(format!("jwe: {}", e)))?;

    let jwe_json =
        serde_json::to_string(&jwe).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    Ok(jwe_json)
}

#[napi(js_name = "createDagJweForKeys")]
pub fn create_dag_jwe_for_keys(
    cleartext: String,
    recipient_keys_json: String,
    recipient_dids: Vec<String>,
    exact: bool,
) -> Result<String> {
    let value: serde_json::Value = serde_json::from_str(&cleartext)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    let recipient_keys: Vec<RecipientKey> = serde_json::from_str(&recipient_keys_json)
        .map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    let prepared =
        prepare_cleartext(&value, None).map_err(|e| Error::from_reason(format!("dag: {}", e)))?;

    let jwe = block_on(JWE::encrypt_to_keys_and_dids(
        &prepared,
        &recipient_keys,
        &recipient_dids,
        exact,
    ))
    .map_err(|e| Error::from_reason(format!("jwe: {}", e)))?;

    let jwe_json =
        serde_json::to_string(&jwe).map_err(|e| Error::from_reason(format!("serde: {}", e)))?;

    Ok(jwe_json)
}

fn decrypt_dag_jwe_inner(
    jwe: String,
    jwks_json: Vec<String>,
) -> std::result::Result<String, (&'static str, String)> {
    let jwe: JWE = serde_json::from_str(&jwe).map_err(|e| ("JWE_MALFORMED", e.to_string()))?;

    let jwks: Vec<JWK> = jwks_json
        .iter()
        .map(|s| serde_json::from_str(s))
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|e| ("JWE_MALFORMED", e.to_string()))?;

    let encrypted_data = jwe
        .decrypt(&jwks)
        .map_err(|e| (jwe_decrypt_error_code(&e), e.to_string()))?;

    // Decode the cleartext (unpad and decode CID)
    let value = decode_cleartext(&encrypted_data).map_err(|_| {
        (
            "JWE_MALFORMED",
            JweDecryptError::Malformed("invalid DAG-CBOR cleartext").to_string(),
        )
    })?;

    serde_json::to_string(&value).map_err(|e| ("JWE_MALFORMED", e.to_string()))
}

#[napi]
pub fn decrypt_dag_jwe(env: Env, jwe: String, jwks_json: Vec<String>) -> Result<String> {
    match decrypt_dag_jwe_inner(jwe, jwks_json) {
        Ok(json) => Ok(json),
        Err((code, message)) => throw_jwe_decrypt_error(&env, code, &message),
    }
}

// Cache management

#[napi]
pub async fn clear_cache() -> Result<String> {
    DIDWeb::clear_cache().await;
    Ok("Cleared".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    const KEY: &str = r#"{"kty":"OKP","crv":"Ed25519","x":"iojj3XQJ8ZX9UtstPLpdcspnCb8dlBIb83SIAbQPb1w","d":"AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE"}"#;
    const DID: &str = "did:key:z6Mkon3Necd6NkkyfoGoHxid2znGc59LU3K7mubaRcFbLfLX";
    const VM: &str = "did:key:z6Mkon3Necd6NkkyfoGoHxid2znGc59LU3K7mubaRcFbLfLX#z6Mkon3Necd6NkkyfoGoHxid2znGc59LU3K7mubaRcFbLfLX";
    const PROOF_CHAIN: &str = include_str!("../tests/fixtures/proof-chain.json");
    const W3C_PROOF_CHAIN: &str = include_str!("../tests/fixtures/proof-chain-w3c.json");

    fn proof_options() -> String {
        json!({
            "type": "DataIntegrityProof",
            "cryptosuite": "eddsa-rdfc-2022",
            "verificationMethod": VM,
            "proofPurpose": "assertionMethod"
        })
        .to_string()
    }

    fn issue(credential: Value) -> Result<String> {
        block_on(issue_credential(
            credential.to_string(),
            proof_options(),
            KEY.to_string(),
            "{}".to_string(),
        ))
    }
    fn verify_with_options(credential: &Value, options: Value) -> Value {
        serde_json::from_str(
            &block_on(verify_credential(
                credential.to_string(),
                options.to_string(),
                "{}".to_string(),
            ))
            .unwrap(),
        )
        .unwrap()
    }

    fn verify(credential: &Value) -> Value {
        verify_with_options(credential, json!({}))
    }

    #[test]
    fn loads_credentials_v1_context_without_www() {
        assert_eq!(
            context_loader("https://w3.org/2018/credentials/v1".to_string()).unwrap(),
            ssi_contexts::CREDENTIALS_V1
        );
    }

    #[test]
    fn accepts_numeric_bitstring_status_list_index() {
        let entry: ssi::vc::revocation::BitstringStatusListEntry = serde_json::from_value(json!({
            "statusPurpose": "revocation",
            "statusListIndex": 436,
            "statusListCredential": "https://example.com/status/1"
        }))
        .unwrap();

        assert_eq!(
            serde_json::to_value(entry).unwrap()["statusListIndex"],
            json!("436")
        );
    }

    #[test]
    fn verifies_url_issuer_with_did_key_verification_method() {
        let credential = json!({
            "@context": [
                "https://www.w3.org/ns/credentials/v2",
                "https://www.w3.org/ns/credentials/examples/v2",
                "https://w3id.org/security/suites/ed25519-2020/v1"
            ],
            "id": "urn:uuid:58172aac-d8ba-11ed-83dd-0b3aef56cc33",
            "type": ["VerifiableCredential", "AlumniCredential"],
            "name": "Alumni Credential",
            "description": "A minimum viable example of an Alumni Credential.",
            "issuer": "https://vc.example/issuers/5678",
            "validFrom": "2023-01-01T00:00:00Z",
            "credentialSubject": {
                "id": "did:example:abcdefgh",
                "alumniOf": "The School of Examples"
            },
            "proof": {
                "type": "Ed25519Signature2020",
                "created": "2023-02-24T23:36:38Z",
                "verificationMethod": "did:key:z6MkrJVnaZkeFzdQyMZu1cgjg7k1pZZ6pvBQ7XJPt4swbTQ2#z6MkrJVnaZkeFzdQyMZu1cgjg7k1pZZ6pvBQ7XJPt4swbTQ2",
                "proofPurpose": "assertionMethod",
                "proofValue": "z57Mm1vboMtZiCyJ4aReZsv8co4Re64Y8GEjL1ZARzMbXZgkARFLqFs1P345NpPGG2hgCrS4nNdvJhpwnrNyG3kEF"
            }
        });
        let result: Value = serde_json::from_str(
            &block_on(verify_credential(
                credential.to_string(),
                "{}".to_string(),
                "{}".to_string(),
            ))
            .unwrap(),
        )
        .unwrap();

        assert!(result["checks"]
            .as_array()
            .unwrap()
            .contains(&json!("proof")));
        assert_eq!(result["errors"], json!([]));
        assert_eq!(
            result["warnings"],
            json!([
                "Issuer authorization was not checked because the credential issuer is not a DID"
            ])
        );

        let filtered_result: Value = serde_json::from_str(
            &block_on(verify_credential(
                credential.to_string(),
                json!({
                    "verificationMethod": credential["proof"]["verificationMethod"]
                })
                .to_string(),
                "{}".to_string(),
            ))
            .unwrap(),
        )
        .unwrap();

        assert!(filtered_result["checks"]
            .as_array()
            .unwrap()
            .contains(&json!("proof")));
        assert_eq!(filtered_result["errors"], json!([]));
        assert_eq!(
            filtered_result["warnings"],
            json!([
                "Issuer authorization was not checked because the credential issuer is not a DID"
            ])
        );
    }

    #[test]
    fn rejects_json_ld_data_loss() {
        let credential = json!({
            "@context": ["https://www.w3.org/2018/credentials/v1"],
            "type": ["VerifiableCredential"],
            "issuer": DID,
            "issuanceDate": "2020-03-16T22:37:26.544Z",
            "credentialSubject": { "id": DID }
        });
        let undefined_type = json!({
            "@context": credential["@context"],
            "type": ["VerifiableCredential", "InvalidType"],
            "issuer": credential["issuer"],
            "issuanceDate": credential["issuanceDate"],
            "credentialSubject": credential["credentialSubject"]
        });
        let undefined_term = json!({
            "@context": credential["@context"],
            "type": credential["type"],
            "issuer": credential["issuer"],
            "issuanceDate": credential["issuanceDate"],
            "credentialSubject": {
                "id": DID,
                "invalidTerm": "invalidTerm"
            }
        });

        for invalid in [undefined_type, undefined_term] {
            assert!(issue(invalid)
                .unwrap_err()
                .to_string()
                .contains("DATA_LOSS_DETECTION_ERROR"));
        }
    }

    #[test]
    fn emits_typed_cryptosuite_context() {
        let credential = json!({
            "@context": ["https://www.w3.org/2018/credentials/v1"],
            "type": ["VerifiableCredential"],
            "issuer": DID,
            "issuanceDate": "2020-03-16T22:37:26.544Z",
            "credentialSubject": { "id": DID }
        });
        let issued: Value = serde_json::from_str(&issue(credential).unwrap()).unwrap();
        let context: Value = serde_json::from_str(
            &context_loader("https://w3id.org/security/data-integrity/v2".to_string()).unwrap(),
        )
        .unwrap();

        assert!(issued["@context"]
            .as_array()
            .unwrap()
            .contains(&json!("https://w3id.org/security/data-integrity/v2")));
        assert_eq!(
            context["@context"]["DataIntegrityProof"]["@context"]["cryptosuite"]["@type"],
            "https://w3id.org/security#cryptosuiteString"
        );
    }

    #[test]
    fn issues_minimal_v2_credential() {
        let credential = json!({
            "@context": ["https://www.w3.org/ns/credentials/v2"],
            "type": ["VerifiableCredential"],
            "issuer": DID,
            "validFrom": "2023-01-01T00:00:00Z",
            "credentialSubject": { "id": DID }
        });
        let issued: Value = serde_json::from_str(&issue(credential).unwrap()).unwrap();

        assert_eq!(issued["proof"]["cryptosuite"], "eddsa-rdfc-2022");
    }

    #[test]
    fn issues_and_verifies_clr_presentation_without_changing_embedded_credential() {
        let mut credential: Value = serde_json::from_str(include_str!(
            "../../../../../lib/ssi/examples/vc-clr.jsonld"
        ))
        .unwrap();
        credential.as_object_mut().unwrap().remove("proof");
        credential["issuer"]["id"] = json!(DID);
        let options = json!({
            "type": "Ed25519Signature2020",
            "verificationMethod": VM,
            "proofPurpose": "assertionMethod"
        })
        .to_string();
        let signed_credential: Value = serde_json::from_str(
            &block_on(issue_credential(
                credential.to_string(),
                options.clone(),
                KEY.to_string(),
                "{}".to_string(),
            ))
            .unwrap(),
        )
        .unwrap();
        let presentation = json!({
            "@context": [
                "https://www.w3.org/2018/credentials/v1",
                "https://ctx.learncard.com/boosts/1.0.1.json"
            ],
            "type": ["VerifiablePresentation"],
            "holder": DID,
            "verifiableCredential": [signed_credential]
        });
        let signed: Value = serde_json::from_str(
            &block_on(issue_presentation(
                presentation.to_string(),
                options.clone(),
                KEY.to_string(),
                "{}".to_string(),
            ))
            .unwrap(),
        )
        .unwrap();
        assert_eq!(
            signed["verifiableCredential"],
            presentation["verifiableCredential"]
        );
        let verification: Value = serde_json::from_str(
            &block_on(verify_presentation(
                signed.to_string(),
                options.clone(),
                "{}".to_string(),
            ))
            .unwrap(),
        )
        .unwrap();
        assert_eq!(verification["errors"], json!([]));
        assert_eq!(verification["checks"], json!(["proof"]));

        let mut changed = signed;
        changed["verifiableCredential"][0]["name"] = json!("Changed transcript");
        let verification: Value = serde_json::from_str(
            &block_on(verify_presentation(
                changed.to_string(),
                options,
                "{}".to_string(),
            ))
            .unwrap(),
        )
        .unwrap();
        assert!(!verification["errors"].as_array().unwrap().is_empty());
    }
    #[test]
    fn verifies_w3c_previous_proof_chain() {
        let credential: Value = serde_json::from_str(W3C_PROOF_CHAIN).unwrap();
        let result = verify(&credential);

        assert!(result["checks"]
            .as_array()
            .unwrap()
            .contains(&json!("proof")));
        assert_eq!(result["errors"], json!([]));
    }

    #[test]
    fn verifies_transitive_filtered_dependencies() {
        let credential: Value = serde_json::from_str(PROOF_CHAIN).unwrap();
        let options = json!({
            "verificationMethod": credential["proof"][0]["verificationMethod"]
        });

        assert_eq!(
            verify_with_options(&credential, options.clone())["errors"],
            json!([])
        );

        let mut corrupted = credential;
        corrupted["proof"][1]["proofValue"] = json!("zInvalidProofValue");
        let result = verify_with_options(&corrupted, options);

        assert_ne!(result["errors"], json!([]));
    }

    #[test]
    fn rejects_proof_set_when_any_proof_is_invalid() {
        let credential = json!({
            "@context": ["https://www.w3.org/ns/credentials/v2"],
            "type": ["VerifiableCredential"],
            "issuer": DID,
            "validFrom": "2026-01-01T00:00:00Z",
            "credentialSubject": { "id": "did:example:subject" }
        });
        let mut issued: Value = serde_json::from_str(&issue(credential).unwrap()).unwrap();
        let valid_proof = issued["proof"].clone();
        let mut invalid_proof = valid_proof.clone();
        invalid_proof["proofValue"] = json!("zInvalidProofValue");
        issued["proof"] = json!([invalid_proof, valid_proof]);
        let result = verify(&issued);

        assert_ne!(result["errors"], json!([]));
        assert!(!result["checks"]
            .as_array()
            .unwrap()
            .contains(&json!("proof")));
    }

    #[test]
    fn xwing_dag_jwe_for_keys_round_trip_and_typed_errors() {
        let xwing_jwk_json = derive_xwing_key_from_jwk(KEY.to_string()).unwrap();
        let xwing_jwk: Value = serde_json::from_str(&xwing_jwk_json).unwrap();
        assert_eq!(xwing_jwk["crv"], json!("LC-X-Wing"));

        let pub_jwk = json!({
            "kty": xwing_jwk["kty"],
            "crv": xwing_jwk["crv"],
            "x": xwing_jwk["x"],
        });
        let keys_json = serde_json::to_string(&json!([{ "jwk": pub_jwk }])).unwrap();
        let payload = json!({ "secret": "pqc-node-native-test", "count": 42 });

        let jwe_json =
            create_dag_jwe_for_keys(payload.to_string(), keys_json, vec![], true).unwrap();
        let jwe_val: Value = serde_json::from_str(&jwe_json).unwrap();
        assert_eq!(jwe_val["recipients"][0]["header"]["alg"], json!("LC-XWING-XC20PKW"));
        assert!(jwe_val["recipients"][0]["header"]["ek"].is_string());
        assert!(jwe_val["recipients"][0]["header"]["epk"].is_object());

        // Decrypt with wallet's Ed25519 key (HKDF-derived X-Wing)
        let decrypted = decrypt_dag_jwe_inner(jwe_json.clone(), vec![KEY.to_string()]).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&decrypted).unwrap(), payload);

        // Wrong key returns JWE_NO_MATCHING_RECIPIENT
        let wrong_key =
            serde_json::to_string(&JWK::generate_ed25519_from_bytes(&[9u8; 32]).unwrap()).unwrap();
        let (code, msg) = decrypt_dag_jwe_inner(jwe_json.clone(), vec![wrong_key]).unwrap_err();
        assert_eq!(code, "JWE_NO_MATCHING_RECIPIENT");
        assert!(msg.contains("JWE_NO_MATCHING_RECIPIENT"));

        // Tampered ciphertext returns JWE_CONTENT_AUTH_FAILED
        let mut tampered = jwe_val;
        tampered["tag"] = json!("AAAAAAAAAAAAAAAAAAAAAA");
        let (code, msg) = decrypt_dag_jwe_inner(tampered.to_string(), vec![KEY.to_string()]).unwrap_err();
        assert_eq!(code, "JWE_CONTENT_AUTH_FAILED");
        assert!(msg.contains("JWE_CONTENT_AUTH_FAILED"));

        // Exact mode rejects unresolved recipient
        assert!(create_dag_jwe_exact(
            payload.to_string(),
            vec![DID.to_string(), "did:unknown:missing".to_string()]
        )
        .is_err());
    }
}
