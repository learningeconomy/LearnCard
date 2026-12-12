# StorageResolve200Response

## Properties

| Name                      | Type                                                                                                                                                                                                            | Description | Notes      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **format**                | **str**                                                                                                                                                                                                         |             |
| **data**                  | **str**                                                                                                                                                                                                         |             |
| **context**               | [**List[BoostSendBoostRequestCredentialAnyOfContextInner]**](BoostSendBoostRequestCredentialAnyOfContextInner.md)                                                                                               |             |
| **id**                    | **str**                                                                                                                                                                                                         |             | [optional] |
| **type**                  | [**BoostSendBoostRequestCredentialAnyOfIssuerAnyOfType**](BoostSendBoostRequestCredentialAnyOfIssuerAnyOfType.md)                                                                                               |             |
| **issuer**                | [**StorageResolve200ResponseAnyOfAnyOfAnyOfAnyOfAnyOfAnyOfIssuer**](StorageResolve200ResponseAnyOfAnyOfAnyOfAnyOfAnyOfAnyOfIssuer.md)                                                                           |             |
| **credential_subject**    | [**BoostSendBoostRequestCredentialAnyOfCredentialSubject**](BoostSendBoostRequestCredentialAnyOfCredentialSubject.md)                                                                                           |             |
| **refresh_service**       | [**BoostSendBoostRequestCredentialAnyOfRefreshService**](BoostSendBoostRequestCredentialAnyOfRefreshService.md)                                                                                                 |             | [optional] |
| **credential_schema**     | [**BoostSendBoostRequestCredentialAnyOfCredentialSchema**](BoostSendBoostRequestCredentialAnyOfCredentialSchema.md)                                                                                             |             | [optional] |
| **issuance_date**         | **str**                                                                                                                                                                                                         |             | [optional] |
| **expiration_date**       | **str**                                                                                                                                                                                                         |             | [optional] |
| **credential_status**     | [**BoostSendBoostRequestCredentialAnyOfRefreshService**](BoostSendBoostRequestCredentialAnyOfRefreshService.md)                                                                                                 |             | [optional] |
| **name**                  | **str**                                                                                                                                                                                                         |             | [optional] |
| **description**           | **str**                                                                                                                                                                                                         |             | [optional] |
| **valid_from**            | **str**                                                                                                                                                                                                         |             | [optional] |
| **valid_until**           | **str**                                                                                                                                                                                                         |             | [optional] |
| **status**                | [**BoostSendBoostRequestCredentialAnyOfRefreshService**](BoostSendBoostRequestCredentialAnyOfRefreshService.md)                                                                                                 |             | [optional] |
| **terms_of_use**          | [**BoostSendBoostRequestCredentialAnyOfRefreshService**](BoostSendBoostRequestCredentialAnyOfRefreshService.md)                                                                                                 |             | [optional] |
| **evidence**              | [**BoostSendBoostRequestCredentialAnyOfEvidence**](BoostSendBoostRequestCredentialAnyOfEvidence.md)                                                                                                             |             | [optional] |
| **render_method**         | [**StorageResolve200ResponseAnyOfAnyOfAnyOfAnyOfAnyOfAnyOfRenderMethod**](StorageResolve200ResponseAnyOfAnyOfAnyOfAnyOfAnyOfAnyOfRenderMethod.md)                                                               |             | [optional] |
| **proof**                 | [**BoostSendBoostRequestCredentialAnyOfProof**](BoostSendBoostRequestCredentialAnyOfProof.md)                                                                                                                   |             |
| **verifiable_credential** | [**StorageResolve200ResponseAnyOfAnyOfAnyOfAnyOf1VerifiableCredential**](StorageResolve200ResponseAnyOfAnyOfAnyOfAnyOf1VerifiableCredential.md)                                                                 |             | [optional] |
| **holder**                | **str**                                                                                                                                                                                                         |             | [optional] |
| **protected**             | **str**                                                                                                                                                                                                         |             |
| **iv**                    | **str**                                                                                                                                                                                                         |             |
| **ciphertext**            | **str**                                                                                                                                                                                                         |             |
| **tag**                   | **str**                                                                                                                                                                                                         |             |
| **aad**                   | **str**                                                                                                                                                                                                         |             | [optional] |
| **recipients**            | [**List[StorageResolve200ResponseAnyOfAnyOfAnyOf1RecipientsInner]**](StorageResolve200ResponseAnyOfAnyOfAnyOf1RecipientsInner.md)                                                                               |             | [optional] |
| **expected_issuers**      | **List[str]**                                                                                                                                                                                                   |             | [optional] |
| **read**                  | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsRead**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsRead.md)                   |             |
| **write**                 | [**StorageResolve200ResponseAnyOf1Write**](StorageResolve200ResponseAnyOf1Write.md)                                                                                                                             |             |
| **hcp**                   | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsHcp**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsHcp.md)                     |             | [optional] |
| **external_grant**        | [**CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsExternalGrant**](CredentialGetHolderExportMetadata200ResponseConsentRecordsInnerTransactionsInnerTermsExternalGrant.md) |             | [optional] |
| **outcomes**              | **List[str]**                                                                                                                                                                                                   |             | [optional] |
| **denied_writers**        | **List[str]**                                                                                                                                                                                                   |             | [optional] |

## Example

```python
from openapi_client.models.storage_resolve200_response import StorageResolve200Response

# TODO update the JSON string below
json = "{}"
# create an instance of StorageResolve200Response from a JSON string
storage_resolve200_response_instance = StorageResolve200Response.from_json(json)
# print the JSON string representation of the object
print(StorageResolve200Response.to_json())

# convert the object into a dict
storage_resolve200_response_dict = storage_resolve200_response_instance.to_dict()
# create an instance of StorageResolve200Response from a dict
storage_resolve200_response_from_dict = StorageResolve200Response.from_dict(storage_resolve200_response_dict)
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
