# openapi_client.ContractsApi

All URIs are relative to _/api_

| Method                                                                                                                                           | HTTP request                                                         | Description                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [**contracts_add_auto_boosts_to_contract**](ContractsApi.md#contracts_add_auto_boosts_to_contract)                                               | **POST** /consent-flow-contracts/autoboosts/add                      | Deprecated: add autoboosts to a contract                                     |
| [**contracts_add_contract_recipient**](ContractsApi.md#contracts_add_contract_recipient)                                                         | **POST** /consent-flow-contract/recipient/add                        | Add a data recipient before first consent                                    |
| [**contracts_cancel_contract_request**](ContractsApi.md#contracts_cancel_contract_request)                                                       | **POST** /consent-flow-contracts/cancel-request                      | Cancels/removes a contract request                                           |
| [**contracts_consent_to_contract**](ContractsApi.md#contracts_consent_to_contract)                                                               | **POST** /consent-flow-contract/consent                              | Consent To Contract                                                          |
| [**contracts_create_consent_flow_contract**](ContractsApi.md#contracts_create_consent_flow_contract)                                             | **POST** /consent-flow-contract                                      | Create Consent Flow Contract                                                 |
| [**contracts_delete_consent_flow_contract**](ContractsApi.md#contracts_delete_consent_flow_contract)                                             | **DELETE** /consent-flow-contract                                    | Delete a Consent Flow Contract                                               |
| [**contracts_delete_credential_from_all_contracts**](ContractsApi.md#contracts_delete_credential_from_all_contracts)                             | **POST** /consent-flow-contract/consent/prune-deleted-uris           | Delete credential references from all consent terms                          |
| [**contracts_deny_contract_request**](ContractsApi.md#contracts_deny_contract_request)                                                           | **POST** /consent-flow-contracts/deny-request                        | Deny a pending contract request as its target                                |
| [**contracts_dismiss_contract_suggestion**](ContractsApi.md#contracts_dismiss_contract_suggestion)                                               | **POST** /consent-flow-contracts/credentials/dismiss                 | Dismiss a suggested credential                                               |
| [**contracts_forward_contract_request_to_profile**](ContractsApi.md#contracts_forward_contract_request_to_profile)                               | **POST** /consent-flow-contracts/forward-request-to-profile          | Forward a contract request                                                   |
| [**contracts_get_all_contract_requests_for_profile**](ContractsApi.md#contracts_get_all_contract_requests_for_profile)                           | **GET** /consent-flow-contracts/all-requests-for-profile             | Get all contract requests for a target profile                               |
| [**contracts_get_all_credentials_for_terms**](ContractsApi.md#contracts_get_all_credentials_for_terms)                                           | **POST** /consent-flow-contracts/credentials                         | Get all credentials written to any terms                                     |
| [**contracts_get_consent_flow_contract**](ContractsApi.md#contracts_get_consent_flow_contract)                                                   | **GET** /consent-flow-contract                                       | Get Consent Flow Contract                                                    |
| [**contracts_get_consent_flow_contracts**](ContractsApi.md#contracts_get_consent_flow_contracts)                                                 | **POST** /consent-flow-contracts                                     | Get Consent Flow Contracts                                                   |
| [**contracts_get_consented_contracts**](ContractsApi.md#contracts_get_consented_contracts)                                                       | **POST** /consent-flow-contracts/consent                             | Gets Consented Contracts                                                     |
| [**contracts_get_consented_data**](ContractsApi.md#contracts_get_consented_data)                                                                 | **POST** /consent-flow-contract/data                                 | Get the data that has been consented for all of your contracts               |
| [**contracts_get_consented_data_for_contract**](ContractsApi.md#contracts_get_consented_data_for_contract)                                       | **POST** /consent-flow-contract/data-for-contract                    | Get the data that has been consented for a contract                          |
| [**contracts_get_consented_data_for_did**](ContractsApi.md#contracts_get_consented_data_for_did)                                                 | **POST** /consent-flow-contract/data-for-did                         | Get the data that has been consented by a did                                |
| [**contracts_get_contract_connections**](ContractsApi.md#contracts_get_contract_connections)                                                     | **GET** /consent-flow-contracts/connections                          | Get the current connections of a contract                                    |
| [**contracts_get_contract_request**](ContractsApi.md#contracts_get_contract_request)                                                             | **GET** /consent-flow-contracts/request                              | Get one contract request by its request ID                                   |
| [**contracts_get_contract_sent_requests**](ContractsApi.md#contracts_get_contract_sent_requests)                                                 | **GET** /consent-flow-contracts/sent-requests                        | Get requests sent for a given contract                                       |
| [**contracts_get_credentials_for_contract**](ContractsApi.md#contracts_get_credentials_for_contract)                                             | **POST** /consent-flow-contract/credentials                          | Get credentials issued via a contract                                        |
| [**contracts_get_paginated_contract_sent_requests**](ContractsApi.md#contracts_get_paginated_contract_sent_requests)                             | **GET** /consent-flow-contracts/sent-requests/page                   | Get a page of requests sent for a contract                                   |
| [**contracts_get_request_status_for_profile**](ContractsApi.md#contracts_get_request_status_for_profile)                                         | **GET** /consent-flow-contracts/request-status                       | Get request status for a specific profile under a contract                   |
| [**contracts_get_shared_insights_requests_for_profile**](ContractsApi.md#contracts_get_shared_insights_requests_for_profile)                     | **GET** /consent-flow-contracts/shared-insights-requests-for-profile | Get profiles a user has shared insights with                                 |
| [**contracts_get_terms_transaction_history**](ContractsApi.md#contracts_get_terms_transaction_history)                                           | **POST** /consent-flow-contract/consent/history                      | Gets Transaction History                                                     |
| [**contracts_mark_contract_request_as_seen**](ContractsApi.md#contracts_mark_contract_request_as_seen)                                           | **POST** /consent-flow-contracts/mark-request-as-seen                | Marks a contract request as seen                                             |
| [**contracts_remove_auto_boosts_from_contract**](ContractsApi.md#contracts_remove_auto_boosts_from_contract)                                     | **POST** /consent-flow-contracts/autoboosts/remove                   | Remove autoboosts from a contract                                            |
| [**contracts_remove_contract_recipient**](ContractsApi.md#contracts_remove_contract_recipient)                                                   | **POST** /consent-flow-contract/recipient/remove                     | Remove a data recipient                                                      |
| [**contracts_send_ai_insight_share_request**](ContractsApi.md#contracts_send_ai_insight_share_request)                                           | **POST** /consent-flow-contracts/ai-insights/share-request           | AI Insights, consent flow share-notifcation request                          |
| [**contracts_send_ai_insights_contract_request**](ContractsApi.md#contracts_send_ai_insights_contract_request)                                   | **POST** /consent-flow-contracts/ai-insights/request                 | AI Insights, consent flow notifcation request                                |
| [**contracts_send_contract_request**](ContractsApi.md#contracts_send_contract_request)                                                           | **POST** /consent-flow-contracts/request                             | Send an attributed contract request                                          |
| [**contracts_sync_credentials_to_contract**](ContractsApi.md#contracts_sync_credentials_to_contract)                                             | **POST** /consent-flow-contract/sync                                 | Sync credentials to a contract                                               |
| [**contracts_update_consent_flow_contract**](ContractsApi.md#contracts_update_consent_flow_contract)                                             | **POST** /consent-flow-contract/update                               | Update Consent Flow Contract                                                 |
| [**contracts_update_consented_contract_terms**](ContractsApi.md#contracts_update_consented_contract_terms)                                       | **POST** /consent-flow-contract/consent/update                       | Updates Contract Terms                                                       |
| [**contracts_update_referral_outcome**](ContractsApi.md#contracts_update_referral_outcome)                                                       | **POST** /consent-flow-contract/outcome                              | Attach or remove a referral outcome                                          |
| [**contracts_verify_consent**](ContractsApi.md#contracts_verify_consent)                                                                         | **GET** /consent-flow-contract/verify                                | Verifies that a profile has consented to a contract                          |
| [**contracts_withdraw_consent**](ContractsApi.md#contracts_withdraw_consent)                                                                     | **DELETE** /consent-flow-contract/consent/withdraw                   | Withdraws Consent                                                            |
| [**contracts_write_credential_to_contract**](ContractsApi.md#contracts_write_credential_to_contract)                                             | **POST** /consent-flow-contract/write                                | Writes a boost credential to a did that has consented to a contract          |
| [**contracts_write_credential_to_contract_via_signing_authority**](ContractsApi.md#contracts_write_credential_to_contract_via_signing_authority) | **POST** /consent-flow-contract/write/via-signing-authority          | Write credential through signing authority for a DID consented to a contract |

# **contracts_add_auto_boosts_to_contract**

> bool contracts_add_auto_boosts_to_contract(contracts_add_auto_boosts_to_contract_request)

Deprecated: add autoboosts to a contract

Deprecated compatibility route. Only the contract owner can add autoboosts through a versioned update; additions require reapproval.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_add_auto_boosts_to_contract_request import ContractsAddAutoBoostsToContractRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_add_auto_boosts_to_contract_request = openapi_client.ContractsAddAutoBoostsToContractRequest() # ContractsAddAutoBoostsToContractRequest |

    try:
        # Deprecated: add autoboosts to a contract
        api_response = api_instance.contracts_add_auto_boosts_to_contract(contracts_add_auto_boosts_to_contract_request)
        print("The response of ContractsApi->contracts_add_auto_boosts_to_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_add_auto_boosts_to_contract: %s\n" % e)
```

### Parameters

| Name                                              | Type                                                                                      | Description | Notes |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_add_auto_boosts_to_contract_request** | [**ContractsAddAutoBoostsToContractRequest**](ContractsAddAutoBoostsToContractRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_add_contract_recipient**

> bool contracts_add_contract_recipient(contracts_add_contract_recipient_request)

Add a data recipient before first consent

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_add_contract_recipient_request import ContractsAddContractRecipientRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_add_contract_recipient_request = openapi_client.ContractsAddContractRecipientRequest() # ContractsAddContractRecipientRequest |

    try:
        # Add a data recipient before first consent
        api_response = api_instance.contracts_add_contract_recipient(contracts_add_contract_recipient_request)
        print("The response of ContractsApi->contracts_add_contract_recipient:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_add_contract_recipient: %s\n" % e)
```

### Parameters

| Name                                         | Type                                                                                | Description | Notes |
| -------------------------------------------- | ----------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_add_contract_recipient_request** | [**ContractsAddContractRecipientRequest**](ContractsAddContractRecipientRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_cancel_contract_request**

> bool contracts_cancel_contract_request(contracts_cancel_contract_request_request)

Cancels/removes a contract request

Cancels a pending generic request while retaining its history. Owner/writers, the requesting recipient, or the target may cancel. Pass requestId, or targetProfileId for a request addressed to a profile. Legacy requests retain deletion behavior.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_cancel_contract_request_request import ContractsCancelContractRequestRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_cancel_contract_request_request = openapi_client.ContractsCancelContractRequestRequest() # ContractsCancelContractRequestRequest |

    try:
        # Cancels/removes a contract request
        api_response = api_instance.contracts_cancel_contract_request(contracts_cancel_contract_request_request)
        print("The response of ContractsApi->contracts_cancel_contract_request:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_cancel_contract_request: %s\n" % e)
```

### Parameters

| Name                                          | Type                                                                                  | Description | Notes |
| --------------------------------------------- | ------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_cancel_contract_request_request** | [**ContractsCancelContractRequestRequest**](ContractsCancelContractRequestRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_consent_to_contract**

> ContractsConsentToContract200Response contracts_consent_to_contract(contracts_consent_to_contract_request)

Consent To Contract

Consents to a Contract with a hard set of terms

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_consent_to_contract200_response import ContractsConsentToContract200Response
from openapi_client.models.contracts_consent_to_contract_request import ContractsConsentToContractRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_consent_to_contract_request = openapi_client.ContractsConsentToContractRequest() # ContractsConsentToContractRequest |

    try:
        # Consent To Contract
        api_response = api_instance.contracts_consent_to_contract(contracts_consent_to_contract_request)
        print("The response of ContractsApi->contracts_consent_to_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_consent_to_contract: %s\n" % e)
```

### Parameters

| Name                                      | Type                                                                          | Description | Notes |
| ----------------------------------------- | ----------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_consent_to_contract_request** | [**ContractsConsentToContractRequest**](ContractsConsentToContractRequest.md) |             |

### Return type

[**ContractsConsentToContract200Response**](ContractsConsentToContract200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_create_consent_flow_contract**

> str contracts_create_consent_flow_contract(contracts_create_consent_flow_contract_request)

Create Consent Flow Contract

Creates a Consent Flow Contract for a profile

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_create_consent_flow_contract_request import ContractsCreateConsentFlowContractRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_create_consent_flow_contract_request = openapi_client.ContractsCreateConsentFlowContractRequest() # ContractsCreateConsentFlowContractRequest |

    try:
        # Create Consent Flow Contract
        api_response = api_instance.contracts_create_consent_flow_contract(contracts_create_consent_flow_contract_request)
        print("The response of ContractsApi->contracts_create_consent_flow_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_create_consent_flow_contract: %s\n" % e)
```

### Parameters

| Name                                               | Type                                                                                          | Description | Notes |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_create_consent_flow_contract_request** | [**ContractsCreateConsentFlowContractRequest**](ContractsCreateConsentFlowContractRequest.md) |             |

### Return type

**str**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_delete_consent_flow_contract**

> bool contracts_delete_consent_flow_contract(uri)

Delete a Consent Flow Contract

This route deletes a Consent Flow Contract

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    uri = 'uri_example' # str |

    try:
        # Delete a Consent Flow Contract
        api_response = api_instance.contracts_delete_consent_flow_contract(uri)
        print("The response of ContractsApi->contracts_delete_consent_flow_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_delete_consent_flow_contract: %s\n" % e)
```

### Parameters

| Name    | Type    | Description | Notes |
| ------- | ------- | ----------- | ----- |
| **uri** | **str** |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_delete_credential_from_all_contracts**

> ContractsDeleteCredentialFromAllContracts200Response contracts_delete_credential_from_all_contracts(contracts_delete_credential_from_all_contracts_request)

Delete credential references from all consent terms

Removes deleted credential URIs from any live consent terms that still reference them

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_delete_credential_from_all_contracts200_response import ContractsDeleteCredentialFromAllContracts200Response
from openapi_client.models.contracts_delete_credential_from_all_contracts_request import ContractsDeleteCredentialFromAllContractsRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_delete_credential_from_all_contracts_request = openapi_client.ContractsDeleteCredentialFromAllContractsRequest() # ContractsDeleteCredentialFromAllContractsRequest |

    try:
        # Delete credential references from all consent terms
        api_response = api_instance.contracts_delete_credential_from_all_contracts(contracts_delete_credential_from_all_contracts_request)
        print("The response of ContractsApi->contracts_delete_credential_from_all_contracts:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_delete_credential_from_all_contracts: %s\n" % e)
```

### Parameters

| Name                                                       | Type                                                                                                        | Description | Notes |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_delete_credential_from_all_contracts_request** | [**ContractsDeleteCredentialFromAllContractsRequest**](ContractsDeleteCredentialFromAllContractsRequest.md) |             |

### Return type

[**ContractsDeleteCredentialFromAllContracts200Response**](ContractsDeleteCredentialFromAllContracts200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_deny_contract_request**

> bool contracts_deny_contract_request(contracts_deny_contract_request_request)

Deny a pending contract request as its target

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_deny_contract_request_request import ContractsDenyContractRequestRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_deny_contract_request_request = openapi_client.ContractsDenyContractRequestRequest() # ContractsDenyContractRequestRequest |

    try:
        # Deny a pending contract request as its target
        api_response = api_instance.contracts_deny_contract_request(contracts_deny_contract_request_request)
        print("The response of ContractsApi->contracts_deny_contract_request:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_deny_contract_request: %s\n" % e)
```

### Parameters

| Name                                        | Type                                                                              | Description | Notes |
| ------------------------------------------- | --------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_deny_contract_request_request** | [**ContractsDenyContractRequestRequest**](ContractsDenyContractRequestRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_dismiss_contract_suggestion**

> bool contracts_dismiss_contract_suggestion(contracts_dismiss_contract_suggestion_request)

Dismiss a suggested credential

Dismisses a credential a contract app suggested (LC-2423). It leaves your incoming list and is recorded on your terms. Idempotent.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_dismiss_contract_suggestion_request import ContractsDismissContractSuggestionRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_dismiss_contract_suggestion_request = openapi_client.ContractsDismissContractSuggestionRequest() # ContractsDismissContractSuggestionRequest |

    try:
        # Dismiss a suggested credential
        api_response = api_instance.contracts_dismiss_contract_suggestion(contracts_dismiss_contract_suggestion_request)
        print("The response of ContractsApi->contracts_dismiss_contract_suggestion:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_dismiss_contract_suggestion: %s\n" % e)
```

### Parameters

| Name                                              | Type                                                                                          | Description | Notes |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_dismiss_contract_suggestion_request** | [**ContractsDismissContractSuggestionRequest**](ContractsDismissContractSuggestionRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_forward_contract_request_to_profile**

> bool contracts_forward_contract_request_to_profile(contracts_forward_contract_request_to_profile_request)

Forward a contract request

Forwards a contract request to another profile

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_forward_contract_request_to_profile_request import ContractsForwardContractRequestToProfileRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_forward_contract_request_to_profile_request = openapi_client.ContractsForwardContractRequestToProfileRequest() # ContractsForwardContractRequestToProfileRequest |

    try:
        # Forward a contract request
        api_response = api_instance.contracts_forward_contract_request_to_profile(contracts_forward_contract_request_to_profile_request)
        print("The response of ContractsApi->contracts_forward_contract_request_to_profile:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_forward_contract_request_to_profile: %s\n" % e)
```

### Parameters

| Name                                                      | Type                                                                                                      | Description | Notes |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_forward_contract_request_to_profile_request** | [**ContractsForwardContractRequestToProfileRequest**](ContractsForwardContractRequestToProfileRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_all_contract_requests_for_profile**

> List[ContractsGetAllContractRequestsForProfile200ResponseInner] contracts_get_all_contract_requests_for_profile(target_profile_id)

Get all contract requests for a target profile

Gets all contract requests from all contracts for a specified target profile. Users can query their own requests. Requests that were sent to a verified email of the profile are attached first (at most 20 per call).

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_all_contract_requests_for_profile200_response_inner import ContractsGetAllContractRequestsForProfile200ResponseInner
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    target_profile_id = 'target_profile_id_example' # str |

    try:
        # Get all contract requests for a target profile
        api_response = api_instance.contracts_get_all_contract_requests_for_profile(target_profile_id)
        print("The response of ContractsApi->contracts_get_all_contract_requests_for_profile:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_all_contract_requests_for_profile: %s\n" % e)
```

### Parameters

| Name                  | Type    | Description | Notes |
| --------------------- | ------- | ----------- | ----- |
| **target_profile_id** | **str** |             |

### Return type

[**List[ContractsGetAllContractRequestsForProfile200ResponseInner]**](ContractsGetAllContractRequestsForProfile200ResponseInner.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_all_credentials_for_terms**

> ContractsGetCredentialsForContract200Response contracts_get_all_credentials_for_terms(contracts_get_all_credentials_for_terms_request=contracts_get_all_credentials_for_terms_request)

Get all credentials written to any terms

Gets all credentials that were written to any terms owned by this profile

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_all_credentials_for_terms_request import ContractsGetAllCredentialsForTermsRequest
from openapi_client.models.contracts_get_credentials_for_contract200_response import ContractsGetCredentialsForContract200Response
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_get_all_credentials_for_terms_request = openapi_client.ContractsGetAllCredentialsForTermsRequest() # ContractsGetAllCredentialsForTermsRequest |  (optional)

    try:
        # Get all credentials written to any terms
        api_response = api_instance.contracts_get_all_credentials_for_terms(contracts_get_all_credentials_for_terms_request=contracts_get_all_credentials_for_terms_request)
        print("The response of ContractsApi->contracts_get_all_credentials_for_terms:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_all_credentials_for_terms: %s\n" % e)
```

### Parameters

| Name                                                | Type                                                                                          | Description | Notes      |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------- | ---------- |
| **contracts_get_all_credentials_for_terms_request** | [**ContractsGetAllCredentialsForTermsRequest**](ContractsGetAllCredentialsForTermsRequest.md) |             | [optional] |

### Return type

[**ContractsGetCredentialsForContract200Response**](ContractsGetCredentialsForContract200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_consent_flow_contract**

> ContractsGetConsentFlowContract200Response contracts_get_consent_flow_contract(uri)

Get Consent Flow Contract

Gets Consent Flow Contract Details

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_consent_flow_contract200_response import ContractsGetConsentFlowContract200Response
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    uri = 'uri_example' # str |

    try:
        # Get Consent Flow Contract
        api_response = api_instance.contracts_get_consent_flow_contract(uri)
        print("The response of ContractsApi->contracts_get_consent_flow_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_consent_flow_contract: %s\n" % e)
```

### Parameters

| Name    | Type    | Description | Notes |
| ------- | ------- | ----------- | ----- |
| **uri** | **str** |             |

### Return type

[**ContractsGetConsentFlowContract200Response**](ContractsGetConsentFlowContract200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_consent_flow_contracts**

> ContractsGetConsentFlowContracts200Response contracts_get_consent_flow_contracts(contracts_get_consent_flow_contracts_request=contracts_get_consent_flow_contracts_request)

Get Consent Flow Contracts

Gets Consent Flow Contracts for a profile

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_consent_flow_contracts200_response import ContractsGetConsentFlowContracts200Response
from openapi_client.models.contracts_get_consent_flow_contracts_request import ContractsGetConsentFlowContractsRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_get_consent_flow_contracts_request = openapi_client.ContractsGetConsentFlowContractsRequest() # ContractsGetConsentFlowContractsRequest |  (optional)

    try:
        # Get Consent Flow Contracts
        api_response = api_instance.contracts_get_consent_flow_contracts(contracts_get_consent_flow_contracts_request=contracts_get_consent_flow_contracts_request)
        print("The response of ContractsApi->contracts_get_consent_flow_contracts:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_consent_flow_contracts: %s\n" % e)
```

### Parameters

| Name                                             | Type                                                                                      | Description | Notes      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------- | ----------- | ---------- |
| **contracts_get_consent_flow_contracts_request** | [**ContractsGetConsentFlowContractsRequest**](ContractsGetConsentFlowContractsRequest.md) |             | [optional] |

### Return type

[**ContractsGetConsentFlowContracts200Response**](ContractsGetConsentFlowContracts200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_consented_contracts**

> ContractsGetConsentedContracts200Response contracts_get_consented_contracts(contracts_get_consented_contracts_request=contracts_get_consented_contracts_request)

Gets Consented Contracts

Gets all consented contracts for a user

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_consented_contracts200_response import ContractsGetConsentedContracts200Response
from openapi_client.models.contracts_get_consented_contracts_request import ContractsGetConsentedContractsRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_get_consented_contracts_request = openapi_client.ContractsGetConsentedContractsRequest() # ContractsGetConsentedContractsRequest |  (optional)

    try:
        # Gets Consented Contracts
        api_response = api_instance.contracts_get_consented_contracts(contracts_get_consented_contracts_request=contracts_get_consented_contracts_request)
        print("The response of ContractsApi->contracts_get_consented_contracts:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_consented_contracts: %s\n" % e)
```

### Parameters

| Name                                          | Type                                                                                  | Description | Notes      |
| --------------------------------------------- | ------------------------------------------------------------------------------------- | ----------- | ---------- |
| **contracts_get_consented_contracts_request** | [**ContractsGetConsentedContractsRequest**](ContractsGetConsentedContractsRequest.md) |             | [optional] |

### Return type

[**ContractsGetConsentedContracts200Response**](ContractsGetConsentedContracts200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_consented_data**

> ContractsGetConsentedData200Response contracts_get_consented_data(contracts_get_consented_data_request=contracts_get_consented_data_request)

Get the data that has been consented for all of your contracts

This route grabs all the data that has been consented for all of your contracts

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_consented_data200_response import ContractsGetConsentedData200Response
from openapi_client.models.contracts_get_consented_data_request import ContractsGetConsentedDataRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_get_consented_data_request = openapi_client.ContractsGetConsentedDataRequest() # ContractsGetConsentedDataRequest |  (optional)

    try:
        # Get the data that has been consented for all of your contracts
        api_response = api_instance.contracts_get_consented_data(contracts_get_consented_data_request=contracts_get_consented_data_request)
        print("The response of ContractsApi->contracts_get_consented_data:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_consented_data: %s\n" % e)
```

### Parameters

| Name                                     | Type                                                                        | Description | Notes      |
| ---------------------------------------- | --------------------------------------------------------------------------- | ----------- | ---------- |
| **contracts_get_consented_data_request** | [**ContractsGetConsentedDataRequest**](ContractsGetConsentedDataRequest.md) |             | [optional] |

### Return type

[**ContractsGetConsentedData200Response**](ContractsGetConsentedData200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_consented_data_for_contract**

> ContractsGetConsentedDataForContract200Response contracts_get_consented_data_for_contract(contracts_get_consented_data_for_contract_request)

Get the data that has been consented for a contract

This route grabs all the data that has been consented for a contract

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_consented_data_for_contract200_response import ContractsGetConsentedDataForContract200Response
from openapi_client.models.contracts_get_consented_data_for_contract_request import ContractsGetConsentedDataForContractRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_get_consented_data_for_contract_request = openapi_client.ContractsGetConsentedDataForContractRequest() # ContractsGetConsentedDataForContractRequest |

    try:
        # Get the data that has been consented for a contract
        api_response = api_instance.contracts_get_consented_data_for_contract(contracts_get_consented_data_for_contract_request)
        print("The response of ContractsApi->contracts_get_consented_data_for_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_consented_data_for_contract: %s\n" % e)
```

### Parameters

| Name                                                  | Type                                                                                              | Description | Notes |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_get_consented_data_for_contract_request** | [**ContractsGetConsentedDataForContractRequest**](ContractsGetConsentedDataForContractRequest.md) |             |

### Return type

[**ContractsGetConsentedDataForContract200Response**](ContractsGetConsentedDataForContract200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_consented_data_for_did**

> ContractsGetConsentedDataForDid200Response contracts_get_consented_data_for_did(contracts_get_consented_data_for_did_request)

Get the data that has been consented by a did

This route grabs all the data that has been consented by a did

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_consented_data_for_did200_response import ContractsGetConsentedDataForDid200Response
from openapi_client.models.contracts_get_consented_data_for_did_request import ContractsGetConsentedDataForDidRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_get_consented_data_for_did_request = openapi_client.ContractsGetConsentedDataForDidRequest() # ContractsGetConsentedDataForDidRequest |

    try:
        # Get the data that has been consented by a did
        api_response = api_instance.contracts_get_consented_data_for_did(contracts_get_consented_data_for_did_request)
        print("The response of ContractsApi->contracts_get_consented_data_for_did:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_consented_data_for_did: %s\n" % e)
```

### Parameters

| Name                                             | Type                                                                                    | Description | Notes |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_get_consented_data_for_did_request** | [**ContractsGetConsentedDataForDidRequest**](ContractsGetConsentedDataForDidRequest.md) |             |

### Return type

[**ContractsGetConsentedDataForDid200Response**](ContractsGetConsentedDataForDid200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_contract_connections**

> ContractsGetContractConnections200Response contracts_get_contract_connections(contract_uri, limit=limit, cursor=cursor)

Get the current connections of a contract

Snapshot of who is currently connected to a contract: one record per consenter whose terms are live, awaiting re-consent or suspended, and not expired. Identifiers only. To stay in sync, read `latestCursor` from the Integration event feed, page through this snapshot, then follow the feed from that cursor; take a new snapshot when the feed answers CURSOR_EXPIRED. The caller must be the contract owner, a contract writer or a data recipient. A profile that only sent a referral and is no longer a data recipient cannot read it, and receives no consent events for the contract either. Each request reads a bounded number of rows, so a page can hold fewer than `limit` records, or none, while `hasMore` is true: keep following `cursor` until `hasMore` is false.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_contract_connections200_response import ContractsGetContractConnections200Response
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contract_uri = 'contract_uri_example' # str |
    limit = 100 # int |  (optional) (default to 100)
    cursor = 'cursor_example' # str |  (optional)

    try:
        # Get the current connections of a contract
        api_response = api_instance.contracts_get_contract_connections(contract_uri, limit=limit, cursor=cursor)
        print("The response of ContractsApi->contracts_get_contract_connections:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_contract_connections: %s\n" % e)
```

### Parameters

| Name             | Type    | Description | Notes                       |
| ---------------- | ------- | ----------- | --------------------------- |
| **contract_uri** | **str** |             |
| **limit**        | **int** |             | [optional] [default to 100] |
| **cursor**       | **str** |             | [optional]                  |

### Return type

[**ContractsGetContractConnections200Response**](ContractsGetContractConnections200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_contract_request**

> ContractsGetContractRequest200Response contracts_get_contract_request(contract_uri, request_id)

Get one contract request by its request ID

Returns the status of a request sent with sendContractRequest. A request addressed to an email shows only that email until it is accepted.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_contract_request200_response import ContractsGetContractRequest200Response
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contract_uri = 'contract_uri_example' # str |
    request_id = 'request_id_example' # str |

    try:
        # Get one contract request by its request ID
        api_response = api_instance.contracts_get_contract_request(contract_uri, request_id)
        print("The response of ContractsApi->contracts_get_contract_request:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_contract_request: %s\n" % e)
```

### Parameters

| Name             | Type    | Description | Notes |
| ---------------- | ------- | ----------- | ----- |
| **contract_uri** | **str** |             |
| **request_id**   | **str** |             |

### Return type

[**ContractsGetContractRequest200Response**](ContractsGetContractRequest200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_contract_sent_requests**

> List[ContractsGetContractSentRequests200ResponseInner] contracts_get_contract_sent_requests(contract_uri)

Get requests sent for a given contract

Legacy array endpoint returning all visible requests. Large lists can exceed the API timeout. Use GET /consent-flow-contracts/sent-requests/page for bounded pagination. Email-addressed requests show target.email and no profile until accepted.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_contract_sent_requests200_response_inner import ContractsGetContractSentRequests200ResponseInner
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contract_uri = 'contract_uri_example' # str |

    try:
        # Get requests sent for a given contract
        api_response = api_instance.contracts_get_contract_sent_requests(contract_uri)
        print("The response of ContractsApi->contracts_get_contract_sent_requests:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_contract_sent_requests: %s\n" % e)
```

### Parameters

| Name             | Type    | Description | Notes |
| ---------------- | ------- | ----------- | ----- |
| **contract_uri** | **str** |             |

### Return type

[**List[ContractsGetContractSentRequests200ResponseInner]**](ContractsGetContractSentRequests200ResponseInner.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_credentials_for_contract**

> ContractsGetCredentialsForContract200Response contracts_get_credentials_for_contract(contracts_get_credentials_for_contract_request)

Get credentials issued via a contract

Gets all credentials that were issued via a contract

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_credentials_for_contract200_response import ContractsGetCredentialsForContract200Response
from openapi_client.models.contracts_get_credentials_for_contract_request import ContractsGetCredentialsForContractRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_get_credentials_for_contract_request = openapi_client.ContractsGetCredentialsForContractRequest() # ContractsGetCredentialsForContractRequest |

    try:
        # Get credentials issued via a contract
        api_response = api_instance.contracts_get_credentials_for_contract(contracts_get_credentials_for_contract_request)
        print("The response of ContractsApi->contracts_get_credentials_for_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_credentials_for_contract: %s\n" % e)
```

### Parameters

| Name                                               | Type                                                                                          | Description | Notes |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_get_credentials_for_contract_request** | [**ContractsGetCredentialsForContractRequest**](ContractsGetCredentialsForContractRequest.md) |             |

### Return type

[**ContractsGetCredentialsForContract200Response**](ContractsGetCredentialsForContract200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_paginated_contract_sent_requests**

> ContractsGetPaginatedContractSentRequests200Response contracts_get_paginated_contract_sent_requests(contract_uri, limit=limit, cursor=cursor)

Get a page of requests sent for a contract

Returns visible requests in ascending send-time and request-ID order, with a stable legacy-row tie-breaker. Default limit 25, maximum 200. Pass the returned cursor only when hasMore is true. Email privacy and caller-specific visibility match the legacy array endpoint.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_paginated_contract_sent_requests200_response import ContractsGetPaginatedContractSentRequests200Response
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contract_uri = 'contract_uri_example' # str |
    limit = 25 # int |  (optional) (default to 25)
    cursor = 'cursor_example' # str |  (optional)

    try:
        # Get a page of requests sent for a contract
        api_response = api_instance.contracts_get_paginated_contract_sent_requests(contract_uri, limit=limit, cursor=cursor)
        print("The response of ContractsApi->contracts_get_paginated_contract_sent_requests:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_paginated_contract_sent_requests: %s\n" % e)
```

### Parameters

| Name             | Type    | Description | Notes                      |
| ---------------- | ------- | ----------- | -------------------------- |
| **contract_uri** | **str** |             |
| **limit**        | **int** |             | [optional] [default to 25] |
| **cursor**       | **str** |             | [optional]                 |

### Return type

[**ContractsGetPaginatedContractSentRequests200Response**](ContractsGetPaginatedContractSentRequests200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_request_status_for_profile**

> ContractsGetRequestStatusForProfile200Response contracts_get_request_status_for_profile(target_profile_id, contract_id=contract_id, contract_uri=contract_uri, request_id=request_id)

Get request status for a specific profile under a contract

Returns the request status and read status for a given profile in a specific contract. A request addressed to an email is returned only to its target until it is accepted; use getContractRequest with the request ID instead.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_request_status_for_profile200_response import ContractsGetRequestStatusForProfile200Response
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    target_profile_id = 'target_profile_id_example' # str |
    contract_id = 'contract_id_example' # str |  (optional)
    contract_uri = 'contract_uri_example' # str |  (optional)
    request_id = 'request_id_example' # str |  (optional)

    try:
        # Get request status for a specific profile under a contract
        api_response = api_instance.contracts_get_request_status_for_profile(target_profile_id, contract_id=contract_id, contract_uri=contract_uri, request_id=request_id)
        print("The response of ContractsApi->contracts_get_request_status_for_profile:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_request_status_for_profile: %s\n" % e)
```

### Parameters

| Name                  | Type    | Description | Notes      |
| --------------------- | ------- | ----------- | ---------- |
| **target_profile_id** | **str** |             |
| **contract_id**       | **str** |             | [optional] |
| **contract_uri**      | **str** |             | [optional] |
| **request_id**        | **str** |             | [optional] |

### Return type

[**ContractsGetRequestStatusForProfile200Response**](ContractsGetRequestStatusForProfile200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_shared_insights_requests_for_profile**

> List[ContractsGetSharedInsightsRequestsForProfile200ResponseInner] contracts_get_shared_insights_requests_for_profile(target_profile_id)

Get profiles a user has shared insights with

Gets profiles with REQUESTED_FOR relationships targeting the current user, including request status.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_shared_insights_requests_for_profile200_response_inner import ContractsGetSharedInsightsRequestsForProfile200ResponseInner
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    target_profile_id = 'target_profile_id_example' # str |

    try:
        # Get profiles a user has shared insights with
        api_response = api_instance.contracts_get_shared_insights_requests_for_profile(target_profile_id)
        print("The response of ContractsApi->contracts_get_shared_insights_requests_for_profile:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_shared_insights_requests_for_profile: %s\n" % e)
```

### Parameters

| Name                  | Type    | Description | Notes |
| --------------------- | ------- | ----------- | ----- |
| **target_profile_id** | **str** |             |

### Return type

[**List[ContractsGetSharedInsightsRequestsForProfile200ResponseInner]**](ContractsGetSharedInsightsRequestsForProfile200ResponseInner.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_get_terms_transaction_history**

> ContractsGetTermsTransactionHistory200Response contracts_get_terms_transaction_history(contracts_get_terms_transaction_history_request)

Gets Transaction History

Gets the transaction history for a set of Consent Flow Contract Terms

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_get_terms_transaction_history200_response import ContractsGetTermsTransactionHistory200Response
from openapi_client.models.contracts_get_terms_transaction_history_request import ContractsGetTermsTransactionHistoryRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_get_terms_transaction_history_request = openapi_client.ContractsGetTermsTransactionHistoryRequest() # ContractsGetTermsTransactionHistoryRequest |

    try:
        # Gets Transaction History
        api_response = api_instance.contracts_get_terms_transaction_history(contracts_get_terms_transaction_history_request)
        print("The response of ContractsApi->contracts_get_terms_transaction_history:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_get_terms_transaction_history: %s\n" % e)
```

### Parameters

| Name                                                | Type                                                                                            | Description | Notes |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_get_terms_transaction_history_request** | [**ContractsGetTermsTransactionHistoryRequest**](ContractsGetTermsTransactionHistoryRequest.md) |             |

### Return type

[**ContractsGetTermsTransactionHistory200Response**](ContractsGetTermsTransactionHistory200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_mark_contract_request_as_seen**

> bool contracts_mark_contract_request_as_seen(contracts_mark_contract_request_as_seen_request)

Marks a contract request as seen

Updates the read status of a contract request to "seen" for the specified target profile. Targets can mark their existing requests seen. Legacy writer behavior is retained for legacy requests.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_mark_contract_request_as_seen_request import ContractsMarkContractRequestAsSeenRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_mark_contract_request_as_seen_request = openapi_client.ContractsMarkContractRequestAsSeenRequest() # ContractsMarkContractRequestAsSeenRequest |

    try:
        # Marks a contract request as seen
        api_response = api_instance.contracts_mark_contract_request_as_seen(contracts_mark_contract_request_as_seen_request)
        print("The response of ContractsApi->contracts_mark_contract_request_as_seen:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_mark_contract_request_as_seen: %s\n" % e)
```

### Parameters

| Name                                                | Type                                                                                          | Description | Notes |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_mark_contract_request_as_seen_request** | [**ContractsMarkContractRequestAsSeenRequest**](ContractsMarkContractRequestAsSeenRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_remove_auto_boosts_from_contract**

> bool contracts_remove_auto_boosts_from_contract(contracts_remove_auto_boosts_from_contract_request)

Remove autoboosts from a contract

Removes one or more autoboosts from an existing consent flow contract, identified by their boost URIs. Only the contract owner may change this configuration.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_remove_auto_boosts_from_contract_request import ContractsRemoveAutoBoostsFromContractRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_remove_auto_boosts_from_contract_request = openapi_client.ContractsRemoveAutoBoostsFromContractRequest() # ContractsRemoveAutoBoostsFromContractRequest |

    try:
        # Remove autoboosts from a contract
        api_response = api_instance.contracts_remove_auto_boosts_from_contract(contracts_remove_auto_boosts_from_contract_request)
        print("The response of ContractsApi->contracts_remove_auto_boosts_from_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_remove_auto_boosts_from_contract: %s\n" % e)
```

### Parameters

| Name                                                   | Type                                                                                                | Description | Notes |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_remove_auto_boosts_from_contract_request** | [**ContractsRemoveAutoBoostsFromContractRequest**](ContractsRemoveAutoBoostsFromContractRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_remove_contract_recipient**

> bool contracts_remove_contract_recipient(contracts_add_contract_recipient_request)

Remove a data recipient

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_add_contract_recipient_request import ContractsAddContractRecipientRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_add_contract_recipient_request = openapi_client.ContractsAddContractRecipientRequest() # ContractsAddContractRecipientRequest |

    try:
        # Remove a data recipient
        api_response = api_instance.contracts_remove_contract_recipient(contracts_add_contract_recipient_request)
        print("The response of ContractsApi->contracts_remove_contract_recipient:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_remove_contract_recipient: %s\n" % e)
```

### Parameters

| Name                                         | Type                                                                                | Description | Notes |
| -------------------------------------------- | ----------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_add_contract_recipient_request** | [**ContractsAddContractRecipientRequest**](ContractsAddContractRecipientRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_send_ai_insight_share_request**

> bool contracts_send_ai_insight_share_request(contracts_send_ai_insight_share_request_request)

AI Insights, consent flow share-notifcation request

Sends the targeted user an AI insights share notification

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_send_ai_insight_share_request_request import ContractsSendAiInsightShareRequestRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_send_ai_insight_share_request_request = openapi_client.ContractsSendAiInsightShareRequestRequest() # ContractsSendAiInsightShareRequestRequest |

    try:
        # AI Insights, consent flow share-notifcation request
        api_response = api_instance.contracts_send_ai_insight_share_request(contracts_send_ai_insight_share_request_request)
        print("The response of ContractsApi->contracts_send_ai_insight_share_request:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_send_ai_insight_share_request: %s\n" % e)
```

### Parameters

| Name                                                | Type                                                                                          | Description | Notes |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_send_ai_insight_share_request_request** | [**ContractsSendAiInsightShareRequestRequest**](ContractsSendAiInsightShareRequestRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_send_ai_insights_contract_request**

> bool contracts_send_ai_insights_contract_request(contracts_send_ai_insights_contract_request_request)

AI Insights, consent flow notifcation request

Sends the targeted user an AI insights consent flow request via a notification

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_send_ai_insights_contract_request_request import ContractsSendAiInsightsContractRequestRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_send_ai_insights_contract_request_request = openapi_client.ContractsSendAiInsightsContractRequestRequest() # ContractsSendAiInsightsContractRequestRequest |

    try:
        # AI Insights, consent flow notifcation request
        api_response = api_instance.contracts_send_ai_insights_contract_request(contracts_send_ai_insights_contract_request_request)
        print("The response of ContractsApi->contracts_send_ai_insights_contract_request:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_send_ai_insights_contract_request: %s\n" % e)
```

### Parameters

| Name                                                    | Type                                                                                                  | Description | Notes |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_send_ai_insights_contract_request_request** | [**ContractsSendAiInsightsContractRequestRequest**](ContractsSendAiInsightsContractRequestRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_send_contract_request**

> ContractsSendContractRequest200Response contracts_send_contract_request(contracts_send_contract_request_request)

Send an attributed contract request

Send to a profile (targetProfileId) or to an email address (targetEmail), never both. Returns the request ID. An email-addressed send always answers pending.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_send_contract_request200_response import ContractsSendContractRequest200Response
from openapi_client.models.contracts_send_contract_request_request import ContractsSendContractRequestRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_send_contract_request_request = openapi_client.ContractsSendContractRequestRequest() # ContractsSendContractRequestRequest |

    try:
        # Send an attributed contract request
        api_response = api_instance.contracts_send_contract_request(contracts_send_contract_request_request)
        print("The response of ContractsApi->contracts_send_contract_request:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_send_contract_request: %s\n" % e)
```

### Parameters

| Name                                        | Type                                                                              | Description | Notes |
| ------------------------------------------- | --------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_send_contract_request_request** | [**ContractsSendContractRequestRequest**](ContractsSendContractRequestRequest.md) |             |

### Return type

[**ContractsSendContractRequest200Response**](ContractsSendContractRequest200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_sync_credentials_to_contract**

> bool contracts_sync_credentials_to_contract(contracts_sync_credentials_to_contract_request)

Sync credentials to a contract

Syncs credentials to a contract that the profile has consented to

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_sync_credentials_to_contract_request import ContractsSyncCredentialsToContractRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_sync_credentials_to_contract_request = openapi_client.ContractsSyncCredentialsToContractRequest() # ContractsSyncCredentialsToContractRequest |

    try:
        # Sync credentials to a contract
        api_response = api_instance.contracts_sync_credentials_to_contract(contracts_sync_credentials_to_contract_request)
        print("The response of ContractsApi->contracts_sync_credentials_to_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_sync_credentials_to_contract: %s\n" % e)
```

### Parameters

| Name                                               | Type                                                                                          | Description | Notes |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_sync_credentials_to_contract_request** | [**ContractsSyncCredentialsToContractRequest**](ContractsSyncCredentialsToContractRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_update_consent_flow_contract**

> ContractsUpdateConsentFlowContract200Response contracts_update_consent_flow_contract(contracts_update_consent_flow_contract_request)

Update Consent Flow Contract

Creates a versioned update to an owned consent flow contract

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_update_consent_flow_contract200_response import ContractsUpdateConsentFlowContract200Response
from openapi_client.models.contracts_update_consent_flow_contract_request import ContractsUpdateConsentFlowContractRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_update_consent_flow_contract_request = openapi_client.ContractsUpdateConsentFlowContractRequest() # ContractsUpdateConsentFlowContractRequest |

    try:
        # Update Consent Flow Contract
        api_response = api_instance.contracts_update_consent_flow_contract(contracts_update_consent_flow_contract_request)
        print("The response of ContractsApi->contracts_update_consent_flow_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_update_consent_flow_contract: %s\n" % e)
```

### Parameters

| Name                                               | Type                                                                                          | Description | Notes |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_update_consent_flow_contract_request** | [**ContractsUpdateConsentFlowContractRequest**](ContractsUpdateConsentFlowContractRequest.md) |             |

### Return type

[**ContractsUpdateConsentFlowContract200Response**](ContractsUpdateConsentFlowContract200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_update_consented_contract_terms**

> bool contracts_update_consented_contract_terms(contracts_update_consented_contract_terms_request)

Updates Contract Terms

Updates the terms for a consented contract

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_update_consented_contract_terms_request import ContractsUpdateConsentedContractTermsRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_update_consented_contract_terms_request = openapi_client.ContractsUpdateConsentedContractTermsRequest() # ContractsUpdateConsentedContractTermsRequest |

    try:
        # Updates Contract Terms
        api_response = api_instance.contracts_update_consented_contract_terms(contracts_update_consented_contract_terms_request)
        print("The response of ContractsApi->contracts_update_consented_contract_terms:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_update_consented_contract_terms: %s\n" % e)
```

### Parameters

| Name                                                  | Type                                                                                                | Description | Notes |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_update_consented_contract_terms_request** | [**ContractsUpdateConsentedContractTermsRequest**](ContractsUpdateConsentedContractTermsRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_update_referral_outcome**

> bool contracts_update_referral_outcome(contracts_update_referral_outcome_request)

Attach or remove a referral outcome

Adds or removes one encrypted outcome URI from consent terms

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_update_referral_outcome_request import ContractsUpdateReferralOutcomeRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_update_referral_outcome_request = openapi_client.ContractsUpdateReferralOutcomeRequest() # ContractsUpdateReferralOutcomeRequest |

    try:
        # Attach or remove a referral outcome
        api_response = api_instance.contracts_update_referral_outcome(contracts_update_referral_outcome_request)
        print("The response of ContractsApi->contracts_update_referral_outcome:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_update_referral_outcome: %s\n" % e)
```

### Parameters

| Name                                          | Type                                                                                  | Description | Notes |
| --------------------------------------------- | ------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_update_referral_outcome_request** | [**ContractsUpdateReferralOutcomeRequest**](ContractsUpdateReferralOutcomeRequest.md) |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_verify_consent**

> bool contracts_verify_consent(uri, profile_id)

Verifies that a profile has consented to a contract

Checks if a profile has consented to the specified contract

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    uri = 'uri_example' # str |
    profile_id = 'profile_id_example' # str |

    try:
        # Verifies that a profile has consented to a contract
        api_response = api_instance.contracts_verify_consent(uri, profile_id)
        print("The response of ContractsApi->contracts_verify_consent:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_verify_consent: %s\n" % e)
```

### Parameters

| Name           | Type    | Description | Notes |
| -------------- | ------- | ----------- | ----- |
| **uri**        | **str** |             |
| **profile_id** | **str** |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_withdraw_consent**

> bool contracts_withdraw_consent(uri)

Withdraws Consent

Withdraws consent by marking the terms as withdrawn, clearing attached outcome references, and removing the cached data for the terms URI. Retains the consent record and transaction history for audit. Previously delivered credential copies are not deleted.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    uri = 'uri_example' # str |

    try:
        # Withdraws Consent
        api_response = api_instance.contracts_withdraw_consent(uri)
        print("The response of ContractsApi->contracts_withdraw_consent:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_withdraw_consent: %s\n" % e)
```

### Parameters

| Name    | Type    | Description | Notes |
| ------- | ------- | ----------- | ----- |
| **uri** | **str** |             |

### Return type

**bool**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **404**     | Not found                  | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_write_credential_to_contract**

> str contracts_write_credential_to_contract(contracts_write_credential_to_contract_request)

Writes a boost credential to a did that has consented to a contract

Writes a boost credential to a did that has consented to a contract

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_write_credential_to_contract_request import ContractsWriteCredentialToContractRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_write_credential_to_contract_request = openapi_client.ContractsWriteCredentialToContractRequest() # ContractsWriteCredentialToContractRequest |

    try:
        # Writes a boost credential to a did that has consented to a contract
        api_response = api_instance.contracts_write_credential_to_contract(contracts_write_credential_to_contract_request)
        print("The response of ContractsApi->contracts_write_credential_to_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_write_credential_to_contract: %s\n" % e)
```

### Parameters

| Name                                               | Type                                                                                          | Description | Notes |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_write_credential_to_contract_request** | [**ContractsWriteCredentialToContractRequest**](ContractsWriteCredentialToContractRequest.md) |             |

### Return type

**str**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **contracts_write_credential_to_contract_via_signing_authority**

> str contracts_write_credential_to_contract_via_signing_authority(contracts_write_credential_to_contract_via_signing_authority_request)

Write credential through signing authority for a DID consented to a contract

Issues and sends a boost credential via a registered signing authority to a DID that has consented to a contract.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.contracts_write_credential_to_contract_via_signing_authority_request import ContractsWriteCredentialToContractViaSigningAuthorityRequest
from openapi_client.rest import ApiException
from pprint import pprint

# Defining the host is optional and defaults to /api
# See configuration.py for a list of all supported configuration parameters.
configuration = openapi_client.Configuration(
    host = "/api"
)

# The client must configure the authentication and authorization parameters
# in accordance with the API server security policy.
# Examples for each auth method are provided below, use the example that
# satisfies your auth use case.

# Configure Bearer authorization: Authorization
configuration = openapi_client.Configuration(
    access_token = os.environ["BEARER_TOKEN"]
)

# Enter a context with an instance of the API client
with openapi_client.ApiClient(configuration) as api_client:
    # Create an instance of the API class
    api_instance = openapi_client.ContractsApi(api_client)
    contracts_write_credential_to_contract_via_signing_authority_request = openapi_client.ContractsWriteCredentialToContractViaSigningAuthorityRequest() # ContractsWriteCredentialToContractViaSigningAuthorityRequest |

    try:
        # Write credential through signing authority for a DID consented to a contract
        api_response = api_instance.contracts_write_credential_to_contract_via_signing_authority(contracts_write_credential_to_contract_via_signing_authority_request)
        print("The response of ContractsApi->contracts_write_credential_to_contract_via_signing_authority:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling ContractsApi->contracts_write_credential_to_contract_via_signing_authority: %s\n" % e)
```

### Parameters

| Name                                                                     | Type                                                                                                                                | Description | Notes |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| **contracts_write_credential_to_contract_via_signing_authority_request** | [**ContractsWriteCredentialToContractViaSigningAuthorityRequest**](ContractsWriteCredentialToContractViaSigningAuthorityRequest.md) |             |

### Return type

**str**

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: application/json
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **400**     | Invalid input data         | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)
