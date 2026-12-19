# openapi_client.HCPV1Api

All URIs are relative to _/api_

| Method                                                                             | HTTP request                              | Description                                      |
| ---------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------ |
| [**hcp_v1_audit_list**](HCPV1Api.md#hcp_v1_audit_list)                             | **POST** /hcp/v1/audit                    | Read the audit log                               |
| [**hcp_v1_credentials_add**](HCPV1Api.md#hcp_v1_credentials_add)                   | **POST** /hcp/v1/credentials/add          | Add a credential to My info                      |
| [**hcp_v1_credentials_dismiss**](HCPV1Api.md#hcp_v1_credentials_dismiss)           | **POST** /hcp/v1/credentials/dismiss      | Dismiss a suggested credential                   |
| [**hcp_v1_credentials_forget**](HCPV1Api.md#hcp_v1_credentials_forget)             | **POST** /hcp/v1/credentials/forget       | Withdraw entries from deleted credentials        |
| [**hcp_v1_credentials_lookup**](HCPV1Api.md#hcp_v1_credentials_lookup)             | **POST** /hcp/v1/credentials/lookup       | Look up credentials by source key                |
| [**hcp_v1_credentials_status**](HCPV1Api.md#hcp_v1_credentials_status)             | **POST** /hcp/v1/credentials/status       | Settle entries drawn from credentials            |
| [**hcp_v1_entries_accept**](HCPV1Api.md#hcp_v1_entries_accept)                     | **POST** /hcp/v1/entries/accept           | Accept a suggested entry                         |
| [**hcp_v1_entries_create**](HCPV1Api.md#hcp_v1_entries_create)                     | **POST** /hcp/v1/entries                  | Create a context entry                           |
| [**hcp_v1_entries_get**](HCPV1Api.md#hcp_v1_entries_get)                           | **POST** /hcp/v1/entries/get              | Get a context entry                              |
| [**hcp_v1_entries_list**](HCPV1Api.md#hcp_v1_entries_list)                         | **POST** /hcp/v1/entries/list             | List the Context Subject&#39;s entries           |
| [**hcp_v1_entries_query**](HCPV1Api.md#hcp_v1_entries_query)                       | **POST** /hcp/v1/entries/query            | Query context entries                            |
| [**hcp_v1_entries_revise**](HCPV1Api.md#hcp_v1_entries_revise)                     | **POST** /hcp/v1/entries/revisions        | Revise a context entry                           |
| [**hcp_v1_entries_withdraw**](HCPV1Api.md#hcp_v1_entries_withdraw)                 | **POST** /hcp/v1/entries/withdraw         | Withdraw a context entry                         |
| [**hcp_v1_export**](HCPV1Api.md#hcp_v1_export)                                     | **POST** /hcp/v1/export                   | Export context                                   |
| [**hcp_v1_grants_create**](HCPV1Api.md#hcp_v1_grants_create)                       | **POST** /hcp/v1/grants                   | Issue a grant to a Context Client                |
| [**hcp_v1_grants_get**](HCPV1Api.md#hcp_v1_grants_get)                             | **GET** /hcp/v1/grants/{grantId}          | Read a grant                                     |
| [**hcp_v1_grants_list**](HCPV1Api.md#hcp_v1_grants_list)                           | **GET** /hcp/v1/grants                    | List grants                                      |
| [**hcp_v1_grants_offer**](HCPV1Api.md#hcp_v1_grants_offer)                         | **GET** /hcp/v1/contract-offer            | Read a contract&#39;s HCP offer                  |
| [**hcp_v1_grants_revoke**](HCPV1Api.md#hcp_v1_grants_revoke)                       | **DELETE** /hcp/v1/grants/{grantId}       | Revoke a grant                                   |
| [**hcp_v1_meta**](HCPV1Api.md#hcp_v1_meta)                                         | **GET** /hcp/v1/meta                      | HCP v1 discovery                                 |
| [**hcp_v1_oauth_approve**](HCPV1Api.md#hcp_v1_oauth_approve)                       | **POST** /hcp/v1/oauth/approve            | Allow an HCP OAuth client                        |
| [**hcp_v1_oauth_approve_from_terms**](HCPV1Api.md#hcp_v1_oauth_approve_from_terms) | **POST** /hcp/v1/oauth/approve-from-terms | Allow an HCP OAuth client from ConsentFlow terms |
| [**hcp_v1_oauth_contract**](HCPV1Api.md#hcp_v1_oauth_contract)                     | **POST** /hcp/v1/oauth/contract           | An HCP OAuth client&#39;s ConsentFlow contract   |
| [**hcp_v1_oauth_deny**](HCPV1Api.md#hcp_v1_oauth_deny)                             | **POST** /hcp/v1/oauth/deny               | Don&#39;t allow an HCP OAuth client              |

# **hcp_v1_audit_list**

> HcpV1AuditList200Response hcp_v1_audit_list(hcp_v1_audit_list_request=hcp_v1_audit_list_request)

Read the audit log

Context Subject only (Draft 3 §8.3). Lifecycle events, newest first, filtered before paging, with an opaque cursor.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_audit_list200_response import HcpV1AuditList200Response
from openapi_client.models.hcp_v1_audit_list_request import HcpV1AuditListRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_audit_list_request = openapi_client.HcpV1AuditListRequest() # HcpV1AuditListRequest |  (optional)

    try:
        # Read the audit log
        api_response = api_instance.hcp_v1_audit_list(hcp_v1_audit_list_request=hcp_v1_audit_list_request)
        print("The response of HCPV1Api->hcp_v1_audit_list:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_audit_list: %s\n" % e)
```

### Parameters

| Name                          | Type                                                  | Description | Notes      |
| ----------------------------- | ----------------------------------------------------- | ----------- | ---------- |
| **hcp_v1_audit_list_request** | [**HcpV1AuditListRequest**](HcpV1AuditListRequest.md) |             | [optional] |

### Return type

[**HcpV1AuditList200Response**](HcpV1AuditList200Response.md)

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

# **hcp_v1_credentials_add**

> HcpV1CredentialsAdd200Response hcp_v1_credentials_add(hcp_v1_credentials_add_request)

Add a credential to My info

Context Subject only. Verifies the credential and that it was issued to the caller, ties it to the wallet credential it came from, then adds one person-declared entry drawn from it, with no credential in its evidence. Idempotent per credential.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_credentials_add200_response import HcpV1CredentialsAdd200Response
from openapi_client.models.hcp_v1_credentials_add_request import HcpV1CredentialsAddRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_credentials_add_request = openapi_client.HcpV1CredentialsAddRequest() # HcpV1CredentialsAddRequest |

    try:
        # Add a credential to My info
        api_response = api_instance.hcp_v1_credentials_add(hcp_v1_credentials_add_request)
        print("The response of HCPV1Api->hcp_v1_credentials_add:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_credentials_add: %s\n" % e)
```

### Parameters

| Name                               | Type                                                            | Description | Notes |
| ---------------------------------- | --------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_credentials_add_request** | [**HcpV1CredentialsAddRequest**](HcpV1CredentialsAddRequest.md) |             |

### Return type

[**HcpV1CredentialsAdd200Response**](HcpV1CredentialsAdd200Response.md)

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

# **hcp_v1_credentials_dismiss**

> HcpV1CredentialsDismiss200Response hcp_v1_credentials_dismiss(hcp_v1_credentials_dismiss_request)

Dismiss a suggested credential

Context Subject only. The credential is not suggested again.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_credentials_dismiss200_response import HcpV1CredentialsDismiss200Response
from openapi_client.models.hcp_v1_credentials_dismiss_request import HcpV1CredentialsDismissRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_credentials_dismiss_request = openapi_client.HcpV1CredentialsDismissRequest() # HcpV1CredentialsDismissRequest |

    try:
        # Dismiss a suggested credential
        api_response = api_instance.hcp_v1_credentials_dismiss(hcp_v1_credentials_dismiss_request)
        print("The response of HCPV1Api->hcp_v1_credentials_dismiss:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_credentials_dismiss: %s\n" % e)
```

### Parameters

| Name                                   | Type                                                                    | Description | Notes |
| -------------------------------------- | ----------------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_credentials_dismiss_request** | [**HcpV1CredentialsDismissRequest**](HcpV1CredentialsDismissRequest.md) |             |

### Return type

[**HcpV1CredentialsDismiss200Response**](HcpV1CredentialsDismiss200Response.md)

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

# **hcp_v1_credentials_forget**

> HcpV1CredentialsForget200Response hcp_v1_credentials_forget(hcp_v1_credentials_forget_request)

Withdraw entries from deleted credentials

Context Subject only. The holder deleted these credentials from their wallet: withdraws the entries drawn from them.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_credentials_forget200_response import HcpV1CredentialsForget200Response
from openapi_client.models.hcp_v1_credentials_forget_request import HcpV1CredentialsForgetRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_credentials_forget_request = openapi_client.HcpV1CredentialsForgetRequest() # HcpV1CredentialsForgetRequest |

    try:
        # Withdraw entries from deleted credentials
        api_response = api_instance.hcp_v1_credentials_forget(hcp_v1_credentials_forget_request)
        print("The response of HCPV1Api->hcp_v1_credentials_forget:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_credentials_forget: %s\n" % e)
```

### Parameters

| Name                                  | Type                                                                  | Description | Notes |
| ------------------------------------- | --------------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_credentials_forget_request** | [**HcpV1CredentialsForgetRequest**](HcpV1CredentialsForgetRequest.md) |             |

### Return type

[**HcpV1CredentialsForget200Response**](HcpV1CredentialsForget200Response.md)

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

# **hcp_v1_credentials_lookup**

> HcpV1CredentialsLookup200Response hcp_v1_credentials_lookup(hcp_v1_credentials_lookup_request)

Look up credentials by source key

Context Subject only. Whether each credential, named only by its source key, is already in My info or was dismissed. The wallet builds suggestions on the device, so no claims are sent. Writes nothing.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_credentials_lookup200_response import HcpV1CredentialsLookup200Response
from openapi_client.models.hcp_v1_credentials_lookup_request import HcpV1CredentialsLookupRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_credentials_lookup_request = openapi_client.HcpV1CredentialsLookupRequest() # HcpV1CredentialsLookupRequest |

    try:
        # Look up credentials by source key
        api_response = api_instance.hcp_v1_credentials_lookup(hcp_v1_credentials_lookup_request)
        print("The response of HCPV1Api->hcp_v1_credentials_lookup:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_credentials_lookup: %s\n" % e)
```

### Parameters

| Name                                  | Type                                                                  | Description | Notes |
| ------------------------------------- | --------------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_credentials_lookup_request** | [**HcpV1CredentialsLookupRequest**](HcpV1CredentialsLookupRequest.md) |             |

### Return type

[**HcpV1CredentialsLookup200Response**](HcpV1CredentialsLookup200Response.md)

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

# **hcp_v1_credentials_status**

> HcpV1CredentialsStatus200Response hcp_v1_credentials_status()

Settle entries drawn from credentials

Context Subject only. Withdraws entries whose credential was revoked and lists those whose credential is suspended.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_credentials_status200_response import HcpV1CredentialsStatus200Response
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
    api_instance = openapi_client.HCPV1Api(api_client)

    try:
        # Settle entries drawn from credentials
        api_response = api_instance.hcp_v1_credentials_status()
        print("The response of HCPV1Api->hcp_v1_credentials_status:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_credentials_status: %s\n" % e)
```

### Parameters

This endpoint does not need any parameter.

### Return type

[**HcpV1CredentialsStatus200Response**](HcpV1CredentialsStatus200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **hcp_v1_entries_accept**

> HcpV1EntriesQuery200ResponseEntriesInner hcp_v1_entries_accept(hcp_v1_entries_accept_request)

Accept a suggested entry

LearnCard addition (LC-2423), Context Subject only. A Context Client without direct write lands entries as `suggested`; accepting one makes it active. Dismiss a suggestion by withdrawing it.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_entries_accept_request import HcpV1EntriesAcceptRequest
from openapi_client.models.hcp_v1_entries_query200_response_entries_inner import HcpV1EntriesQuery200ResponseEntriesInner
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_entries_accept_request = openapi_client.HcpV1EntriesAcceptRequest() # HcpV1EntriesAcceptRequest |

    try:
        # Accept a suggested entry
        api_response = api_instance.hcp_v1_entries_accept(hcp_v1_entries_accept_request)
        print("The response of HCPV1Api->hcp_v1_entries_accept:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_entries_accept: %s\n" % e)
```

### Parameters

| Name                              | Type                                                          | Description | Notes |
| --------------------------------- | ------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_entries_accept_request** | [**HcpV1EntriesAcceptRequest**](HcpV1EntriesAcceptRequest.md) |             |

### Return type

[**HcpV1EntriesQuery200ResponseEntriesInner**](HcpV1EntriesQuery200ResponseEntriesInner.md)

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

# **hcp_v1_entries_create**

> HcpV1EntriesCreate200Response hcp_v1_entries_create(hcp_v1_entries_create_request)

Create a context entry

HCP Create (Draft 3 §5.2.3). The Context Subject writes to their own context; a Context Client writes under `grantId` and receives a disclosure.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_entries_create200_response import HcpV1EntriesCreate200Response
from openapi_client.models.hcp_v1_entries_create_request import HcpV1EntriesCreateRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_entries_create_request = openapi_client.HcpV1EntriesCreateRequest() # HcpV1EntriesCreateRequest |

    try:
        # Create a context entry
        api_response = api_instance.hcp_v1_entries_create(hcp_v1_entries_create_request)
        print("The response of HCPV1Api->hcp_v1_entries_create:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_entries_create: %s\n" % e)
```

### Parameters

| Name                              | Type                                                          | Description | Notes |
| --------------------------------- | ------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_entries_create_request** | [**HcpV1EntriesCreateRequest**](HcpV1EntriesCreateRequest.md) |             |

### Return type

[**HcpV1EntriesCreate200Response**](HcpV1EntriesCreate200Response.md)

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

# **hcp_v1_entries_get**

> HcpV1EntriesGet200Response hcp_v1_entries_get(hcp_v1_entries_get_request)

Get a context entry

HCP Get Entry (Draft 3 §5.2.2). A Context Client names the entry by `ref`; the Context Subject by `entryId`.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_entries_get200_response import HcpV1EntriesGet200Response
from openapi_client.models.hcp_v1_entries_get_request import HcpV1EntriesGetRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_entries_get_request = openapi_client.HcpV1EntriesGetRequest() # HcpV1EntriesGetRequest |

    try:
        # Get a context entry
        api_response = api_instance.hcp_v1_entries_get(hcp_v1_entries_get_request)
        print("The response of HCPV1Api->hcp_v1_entries_get:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_entries_get: %s\n" % e)
```

### Parameters

| Name                           | Type                                                    | Description | Notes |
| ------------------------------ | ------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_entries_get_request** | [**HcpV1EntriesGetRequest**](HcpV1EntriesGetRequest.md) |             |

### Return type

[**HcpV1EntriesGet200Response**](HcpV1EntriesGet200Response.md)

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

# **hcp_v1_entries_list**

> HcpV1EntriesList200Response hcp_v1_entries_list(hcp_v1_entries_list_request=hcp_v1_entries_list_request)

List the Context Subject's entries

LearnCard addition, Context Subject only. Whole entries, newest first, withdrawn ones only when `statuses` asks. Records no audit event.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_entries_list200_response import HcpV1EntriesList200Response
from openapi_client.models.hcp_v1_entries_list_request import HcpV1EntriesListRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_entries_list_request = openapi_client.HcpV1EntriesListRequest() # HcpV1EntriesListRequest |  (optional)

    try:
        # List the Context Subject's entries
        api_response = api_instance.hcp_v1_entries_list(hcp_v1_entries_list_request=hcp_v1_entries_list_request)
        print("The response of HCPV1Api->hcp_v1_entries_list:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_entries_list: %s\n" % e)
```

### Parameters

| Name                            | Type                                                      | Description | Notes      |
| ------------------------------- | --------------------------------------------------------- | ----------- | ---------- |
| **hcp_v1_entries_list_request** | [**HcpV1EntriesListRequest**](HcpV1EntriesListRequest.md) |             | [optional] |

### Return type

[**HcpV1EntriesList200Response**](HcpV1EntriesList200Response.md)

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

# **hcp_v1_entries_query**

> HcpV1EntriesQuery200Response hcp_v1_entries_query(hcp_v1_entries_query_request)

Query context entries

HCP Query (Draft 3 §5.2.1). Returns at most `maxEntries` (default 5, ceiling 20) active entries in the categories the grant reads for `purpose`, in lexical relevance order. Not paginated.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_entries_query200_response import HcpV1EntriesQuery200Response
from openapi_client.models.hcp_v1_entries_query_request import HcpV1EntriesQueryRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_entries_query_request = openapi_client.HcpV1EntriesQueryRequest() # HcpV1EntriesQueryRequest |

    try:
        # Query context entries
        api_response = api_instance.hcp_v1_entries_query(hcp_v1_entries_query_request)
        print("The response of HCPV1Api->hcp_v1_entries_query:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_entries_query: %s\n" % e)
```

### Parameters

| Name                             | Type                                                        | Description | Notes |
| -------------------------------- | ----------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_entries_query_request** | [**HcpV1EntriesQueryRequest**](HcpV1EntriesQueryRequest.md) |             |

### Return type

[**HcpV1EntriesQuery200Response**](HcpV1EntriesQuery200Response.md)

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

# **hcp_v1_entries_revise**

> HcpV1EntriesQuery200ResponseEntriesInner hcp_v1_entries_revise(hcp_v1_entries_revise_request)

Revise a context entry

HCP Revise (Draft 3 §5.2.4). Appends a new immutable version. Fails with version-conflict (409) unless `expectedVersion` is the current version.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_entries_query200_response_entries_inner import HcpV1EntriesQuery200ResponseEntriesInner
from openapi_client.models.hcp_v1_entries_revise_request import HcpV1EntriesReviseRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_entries_revise_request = openapi_client.HcpV1EntriesReviseRequest() # HcpV1EntriesReviseRequest |

    try:
        # Revise a context entry
        api_response = api_instance.hcp_v1_entries_revise(hcp_v1_entries_revise_request)
        print("The response of HCPV1Api->hcp_v1_entries_revise:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_entries_revise: %s\n" % e)
```

### Parameters

| Name                              | Type                                                          | Description | Notes |
| --------------------------------- | ------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_entries_revise_request** | [**HcpV1EntriesReviseRequest**](HcpV1EntriesReviseRequest.md) |             |

### Return type

[**HcpV1EntriesQuery200ResponseEntriesInner**](HcpV1EntriesQuery200ResponseEntriesInner.md)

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

# **hcp_v1_entries_withdraw**

> HcpV1EntriesWithdraw200Response hcp_v1_entries_withdraw(hcp_v1_entries_withdraw_request)

Withdraw a context entry

HCP Withdraw (Draft 3 §5.2.5). Soft delete: hides the entry from Context Clients and keeps it for the Context Subject. Idempotent.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_entries_withdraw200_response import HcpV1EntriesWithdraw200Response
from openapi_client.models.hcp_v1_entries_withdraw_request import HcpV1EntriesWithdrawRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_entries_withdraw_request = openapi_client.HcpV1EntriesWithdrawRequest() # HcpV1EntriesWithdrawRequest |

    try:
        # Withdraw a context entry
        api_response = api_instance.hcp_v1_entries_withdraw(hcp_v1_entries_withdraw_request)
        print("The response of HCPV1Api->hcp_v1_entries_withdraw:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_entries_withdraw: %s\n" % e)
```

### Parameters

| Name                                | Type                                                              | Description | Notes |
| ----------------------------------- | ----------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_entries_withdraw_request** | [**HcpV1EntriesWithdrawRequest**](HcpV1EntriesWithdrawRequest.md) |             |

### Return type

[**HcpV1EntriesWithdraw200Response**](HcpV1EntriesWithdraw200Response.md)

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

# **hcp_v1_export**

> HcpV1Export200Response hcp_v1_export(hcp_v1_export_request=hcp_v1_export_request)

Export context

Context Subject only (Draft 3 §5.4.1). Every held entry in every status unless `excludeDeleted`; superseded versions when `includeVersions`.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_export200_response import HcpV1Export200Response
from openapi_client.models.hcp_v1_export_request import HcpV1ExportRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_export_request = openapi_client.HcpV1ExportRequest() # HcpV1ExportRequest |  (optional)

    try:
        # Export context
        api_response = api_instance.hcp_v1_export(hcp_v1_export_request=hcp_v1_export_request)
        print("The response of HCPV1Api->hcp_v1_export:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_export: %s\n" % e)
```

### Parameters

| Name                      | Type                                            | Description | Notes      |
| ------------------------- | ----------------------------------------------- | ----------- | ---------- |
| **hcp_v1_export_request** | [**HcpV1ExportRequest**](HcpV1ExportRequest.md) |             | [optional] |

### Return type

[**HcpV1Export200Response**](HcpV1Export200Response.md)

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

# **hcp_v1_grants_create**

> HcpV1GrantsCreate200Response hcp_v1_grants_create(hcp_v1_grants_create_request)

Issue a grant to a Context Client

Context Subject only. Grants a client DID actions on categories for named purposes. Temporary by default (4h, at most 24h).

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_grants_create200_response import HcpV1GrantsCreate200Response
from openapi_client.models.hcp_v1_grants_create_request import HcpV1GrantsCreateRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_grants_create_request = openapi_client.HcpV1GrantsCreateRequest() # HcpV1GrantsCreateRequest |

    try:
        # Issue a grant to a Context Client
        api_response = api_instance.hcp_v1_grants_create(hcp_v1_grants_create_request)
        print("The response of HCPV1Api->hcp_v1_grants_create:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_grants_create: %s\n" % e)
```

### Parameters

| Name                             | Type                                                        | Description | Notes |
| -------------------------------- | ----------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_grants_create_request** | [**HcpV1GrantsCreateRequest**](HcpV1GrantsCreateRequest.md) |             |

### Return type

[**HcpV1GrantsCreate200Response**](HcpV1GrantsCreate200Response.md)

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

# **hcp_v1_grants_get**

> HcpV1GrantsCreate200Response hcp_v1_grants_get(grant_id)

Read a grant

The Context Subject reads any of their grants; a Context Client reads its own (Draft 3 §5.2.6).

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_grants_create200_response import HcpV1GrantsCreate200Response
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
    api_instance = openapi_client.HCPV1Api(api_client)
    grant_id = 'grant_id_example' # str |

    try:
        # Read a grant
        api_response = api_instance.hcp_v1_grants_get(grant_id)
        print("The response of HCPV1Api->hcp_v1_grants_get:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_grants_get: %s\n" % e)
```

### Parameters

| Name         | Type    | Description | Notes |
| ------------ | ------- | ----------- | ----- |
| **grant_id** | **str** |             |

### Return type

[**HcpV1GrantsCreate200Response**](HcpV1GrantsCreate200Response.md)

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

# **hcp_v1_grants_list**

> List[HcpV1GrantsList200ResponseInner] hcp_v1_grants_list(status=status)

List grants

Context Subject only (Draft 3 §5.4). Filters by status; default active.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_grants_list200_response_inner import HcpV1GrantsList200ResponseInner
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
    api_instance = openapi_client.HCPV1Api(api_client)
    status = 'active' # str |  (optional) (default to 'active')

    try:
        # List grants
        api_response = api_instance.hcp_v1_grants_list(status=status)
        print("The response of HCPV1Api->hcp_v1_grants_list:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_grants_list: %s\n" % e)
```

### Parameters

| Name       | Type    | Description | Notes                                    |
| ---------- | ------- | ----------- | ---------------------------------------- |
| **status** | **str** |             | [optional] [default to &#39;active&#39;] |

### Return type

[**List[HcpV1GrantsList200ResponseInner]**](HcpV1GrantsList200ResponseInner.md)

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

# **hcp_v1_grants_offer**

> HcpV1GrantsOffer200Response hcp_v1_grants_offer(contract_uri)

Read a contract's HCP offer

LearnCard addition (LC-2421). Context Subject only. What allowing a ConsentFlow contract's agents would grant, resolved from the contract's HCP section, with the contract's name and owner profile.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_grants_offer200_response import HcpV1GrantsOffer200Response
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
    api_instance = openapi_client.HCPV1Api(api_client)
    contract_uri = 'contract_uri_example' # str |

    try:
        # Read a contract's HCP offer
        api_response = api_instance.hcp_v1_grants_offer(contract_uri)
        print("The response of HCPV1Api->hcp_v1_grants_offer:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_grants_offer: %s\n" % e)
```

### Parameters

| Name             | Type    | Description | Notes |
| ---------------- | ------- | ----------- | ----- |
| **contract_uri** | **str** |             |

### Return type

[**HcpV1GrantsOffer200Response**](HcpV1GrantsOffer200Response.md)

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

# **hcp_v1_grants_revoke**

> HcpV1GrantsCreate200Response hcp_v1_grants_revoke(grant_id)

Revoke a grant

The Context Subject revokes any of their grants; a Context Client relinquishes its own (Draft 3 §5.2.7, §6.2). Idempotent.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_grants_create200_response import HcpV1GrantsCreate200Response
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
    api_instance = openapi_client.HCPV1Api(api_client)
    grant_id = 'grant_id_example' # str |

    try:
        # Revoke a grant
        api_response = api_instance.hcp_v1_grants_revoke(grant_id)
        print("The response of HCPV1Api->hcp_v1_grants_revoke:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_grants_revoke: %s\n" % e)
```

### Parameters

| Name         | Type    | Description | Notes |
| ------------ | ------- | ----------- | ----- |
| **grant_id** | **str** |             |

### Return type

[**HcpV1GrantsCreate200Response**](HcpV1GrantsCreate200Response.md)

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

# **hcp_v1_meta**

> HcpV1Meta200Response hcp_v1_meta()

HCP v1 discovery

Version, pinned spec commit, supported operations and categories. No authentication.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_meta200_response import HcpV1Meta200Response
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
    api_instance = openapi_client.HCPV1Api(api_client)

    try:
        # HCP v1 discovery
        api_response = api_instance.hcp_v1_meta()
        print("The response of HCPV1Api->hcp_v1_meta:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_meta: %s\n" % e)
```

### Parameters

This endpoint does not need any parameter.

### Return type

[**HcpV1Meta200Response**](HcpV1Meta200Response.md)

### Authorization

[Authorization](../README.md#Authorization)

### HTTP request headers

- **Content-Type**: Not defined
- **Accept**: application/json

### HTTP response details

| Status code | Description                | Response headers |
| ----------- | -------------------------- | ---------------- |
| **200**     | Successful response        | -                |
| **401**     | Authorization not provided | -                |
| **403**     | Insufficient access        | -                |
| **500**     | Internal server error      | -                |

[[Back to top]](#) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to Model list]](../README.md#documentation-for-models) [[Back to README]](../README.md)

# **hcp_v1_oauth_approve**

> HcpV1OauthApprove200Response hcp_v1_oauth_approve(hcp_v1_oauth_approve_request)

Allow an HCP OAuth client

LearnCard addition, Context Subject only. Verifies the HCP OAuth AS's signed request ticket, issues a fresh grant to the OAuth client's DID with the requested scopes for the duration the person picked (1h, 4h or 24h, default 4h; ongoing only with confirmOngoing) and returns the AS URL that completes the sign-in.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_oauth_approve200_response import HcpV1OauthApprove200Response
from openapi_client.models.hcp_v1_oauth_approve_request import HcpV1OauthApproveRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_oauth_approve_request = openapi_client.HcpV1OauthApproveRequest() # HcpV1OauthApproveRequest |

    try:
        # Allow an HCP OAuth client
        api_response = api_instance.hcp_v1_oauth_approve(hcp_v1_oauth_approve_request)
        print("The response of HCPV1Api->hcp_v1_oauth_approve:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_oauth_approve: %s\n" % e)
```

### Parameters

| Name                             | Type                                                        | Description | Notes |
| -------------------------------- | ----------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_oauth_approve_request** | [**HcpV1OauthApproveRequest**](HcpV1OauthApproveRequest.md) |             |

### Return type

[**HcpV1OauthApprove200Response**](HcpV1OauthApprove200Response.md)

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

# **hcp_v1_oauth_approve_from_terms**

> HcpV1OauthApprove200Response hcp_v1_oauth_approve_from_terms(hcp_v1_oauth_contract_request)

Allow an HCP OAuth client from ConsentFlow terms

LearnCard addition (LC-2461), Context Subject only. Verifies the HCP OAuth AS's signed request ticket, finds the grant the person's ConsentFlow terms issued to the client during this sign-in, and returns the AS URL that completes it. The token follows those terms.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_oauth_approve200_response import HcpV1OauthApprove200Response
from openapi_client.models.hcp_v1_oauth_contract_request import HcpV1OauthContractRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_oauth_contract_request = openapi_client.HcpV1OauthContractRequest() # HcpV1OauthContractRequest |

    try:
        # Allow an HCP OAuth client from ConsentFlow terms
        api_response = api_instance.hcp_v1_oauth_approve_from_terms(hcp_v1_oauth_contract_request)
        print("The response of HCPV1Api->hcp_v1_oauth_approve_from_terms:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_oauth_approve_from_terms: %s\n" % e)
```

### Parameters

| Name                              | Type                                                          | Description | Notes |
| --------------------------------- | ------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_oauth_contract_request** | [**HcpV1OauthContractRequest**](HcpV1OauthContractRequest.md) |             |

### Return type

[**HcpV1OauthApprove200Response**](HcpV1OauthApprove200Response.md)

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

# **hcp_v1_oauth_contract**

> HcpV1OauthContract200Response hcp_v1_oauth_contract(hcp_v1_oauth_contract_request)

An HCP OAuth client's ConsentFlow contract

LearnCard addition (LC-2461), Context Subject only. Verifies the HCP OAuth AS's signed request ticket and returns the ConsentFlow contract the person accepts to let the client in: one per client and set of requested categories, created on first use. Accepting it and issuing the grant from the terms comes before oauth.approveFromTerms.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_oauth_contract200_response import HcpV1OauthContract200Response
from openapi_client.models.hcp_v1_oauth_contract_request import HcpV1OauthContractRequest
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_oauth_contract_request = openapi_client.HcpV1OauthContractRequest() # HcpV1OauthContractRequest |

    try:
        # An HCP OAuth client's ConsentFlow contract
        api_response = api_instance.hcp_v1_oauth_contract(hcp_v1_oauth_contract_request)
        print("The response of HCPV1Api->hcp_v1_oauth_contract:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_oauth_contract: %s\n" % e)
```

### Parameters

| Name                              | Type                                                          | Description | Notes |
| --------------------------------- | ------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_oauth_contract_request** | [**HcpV1OauthContractRequest**](HcpV1OauthContractRequest.md) |             |

### Return type

[**HcpV1OauthContract200Response**](HcpV1OauthContract200Response.md)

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

# **hcp_v1_oauth_deny**

> HcpV1OauthDeny200Response hcp_v1_oauth_deny(hcp_v1_oauth_contract_request)

Don't allow an HCP OAuth client

LearnCard addition, Context Subject only. Verifies the HCP OAuth AS's signed request ticket, issues nothing, and returns the AS URL that answers the client access_denied on its registered redirect_uri.

### Example

- Bearer Authentication (Authorization):

```python
import openapi_client
from openapi_client.models.hcp_v1_oauth_contract_request import HcpV1OauthContractRequest
from openapi_client.models.hcp_v1_oauth_deny200_response import HcpV1OauthDeny200Response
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
    api_instance = openapi_client.HCPV1Api(api_client)
    hcp_v1_oauth_contract_request = openapi_client.HcpV1OauthContractRequest() # HcpV1OauthContractRequest |

    try:
        # Don't allow an HCP OAuth client
        api_response = api_instance.hcp_v1_oauth_deny(hcp_v1_oauth_contract_request)
        print("The response of HCPV1Api->hcp_v1_oauth_deny:\n")
        pprint(api_response)
    except Exception as e:
        print("Exception when calling HCPV1Api->hcp_v1_oauth_deny: %s\n" % e)
```

### Parameters

| Name                              | Type                                                          | Description | Notes |
| --------------------------------- | ------------------------------------------------------------- | ----------- | ----- |
| **hcp_v1_oauth_contract_request** | [**HcpV1OauthContractRequest**](HcpV1OauthContractRequest.md) |             |

### Return type

[**HcpV1OauthDeny200Response**](HcpV1OauthDeny200Response.md)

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
