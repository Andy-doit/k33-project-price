B=http://127.0.0.1:3015/api/v1
post() { printf '%s' "$2" > body.json; code=$(curl -s -b ck.txt -H Origin:http://127.0.0.1:3015 -H 'Content-Type: application/json; charset=utf-8' -X POST "$B$1" --data-binary @body.json -o resp.txt -w "%{http_code}"); echo "$code $1 $(printf '%s' "$2" | cut -c1-60) => $(head -c 150 resp.txt)"; }
LONG=$(node -e "console.log('x'.repeat(100000))")
post /quotes/compare '{"region":"USA","weight_kg":-3}'
post /quotes/compare '{"region":"USA","weight_kg":0}'
post /quotes/compare '{"region":"USA","weight_kg":1e308}'
post /quotes/compare '{"region":"USA","weight_kg":"abc"}'
post /quotes/compare '{"region":"USA","weight_kg":3,"length_cm":-1,"width_cm":10,"height_cm":10}'
post /quotes/compare '{"region":"USA","weight_kg":3,"markup_percent":-500}'
post /quotes/compare '{"region":"USA","weight_kg":3,"markup_percent":1e9}'
post /quotes/compare "{\"region\":\"$LONG\",\"weight_kg\":3}"
post /quotes/compare '{"region":{"$gt":""},"weight_kg":3}'
post /quotes/simulate '{"partner_id":"DAI_LY_THU_A","service_code":"x","region":"USA","weight_kg":3,"markup_percent":-100}'
post /quotes/compare '{"region":"USA","weight_kg":3,"package_count":1e9}'
