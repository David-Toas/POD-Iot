# API contract

Base path `/api/v1`. Send `Authorization: Bearer <token or device key>`.
Errors: `{"error":{"code":"BAD_REQUEST","message":"Validation failed","details":[{"path":"name","message":"..."}]}}`
Status codes: 400 invalid, 401 bad credentials, 403 role, 404, 409 duplicate device, 413, 429, 500.

| Method and route                                                      | Auth   | Notes                             |
| --------------------------------------------------------------------- | ------ | --------------------------------- |
| POST /auth/login                                                      | none   | returns a 15 minute token         |
| POST /devices                                                         | admin  | returns `apiKey` once             |
| GET /devices?site=&status=&limit=&offset=                             | user   |                                   |
| GET /devices/{id}                                                     | user   |                                   |
| POST /devices/{id}/key                                                | admin  | rotate; old key stops immediately |
| DELETE /devices/{id}/key                                              | admin  | revoke (204)                      |
| POST /devices/{id}/telemetry                                          | device | 1 to 500 readings, 256 KB max     |
| GET /devices/{id}/readings?parameter=&from=&to=&order=&limit=&cursor= | user   | keyset pagination                 |
| GET /alerts?status=&severity=&deviceId=&limit=&offset=                | user   |                                   |
| PUT /thresholds/{parameter}                                           | admin  | applies to new readings           |
| GET /dashboard/summary                                                | user   |                                   |
| GET /health                                                           | none   |                                   |

## Examples

    POST /api/v1/auth/login
    {"email":"admin@example.com","password":"<password>"}
    -> 200 {"accessToken":"<jwt>","expiresIn":900}

    POST /api/v1/devices
    {"deviceId":"POD-LOOP-002","name":"Loop 2","site":"Plant A","metadata":{"firmware":"1.0"}}
    -> 201 {"deviceId":"POD-LOOP-002","name":"Loop 2","site":"Plant A","metadata":{"firmware":"1.0"},
            "status":"never_seen","lastSeenAt":null,"createdAt":"<time>","apiKey":"pod_<key>"}

    POST /api/v1/devices/POD-LOOP-002/telemetry      (use a current recordedAt)
    {"deviceId":"POD-LOOP-002","readings":[
      {"parameter":"ph","value":7.2,"unit":"pH","recordedAt": "2026-12-23T17:51:35.341Z"},
      {"parameter":"salinity","value":1,"unit":"ppt","recordedAt": "2026-12-23T17:51:35.341Z"}]}
    -> 200 {"accepted":1,"duplicates":0,"conflicts":0,"quarantined":[{"index":1,"reason":"unsupported parameter"}]}

    GET /api/v1/devices/POD-LOOP-002/readings?parameter=ph&limit=1
    -> 200 {"data":[{"parameter":"ph","value":7.2,"unit":"pH","recordedAt":"<time>","receivedAt":"<time>"}],"nextCursor":null}

    PUT /api/v1/thresholds/ph
    {"min":6.5,"max":8.5,"severity":"warning"}

    GET /api/v1/alerts?status=open
    -> 200 {"data":[{"id":"1","deviceId":"POD-LOOP-002","type":"threshold","parameter":"ph","severity":"warning",
            "status":"open","message":"ph is 9.1, outside the configured range", "...":"..."}],"page":{"limit":20,"offset":0}}

    GET /api/v1/dashboard/summary
    -> 200 {"total":2,"online":1,"stale":0,"offline":0,"neverSeen":1,"alerting":0}
