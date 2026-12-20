"""Configure a pinned upstream native app checkout, not the App Store binary."""
import os, pathlib, re, subprocess, sys

pin = '44dc442b14395bdc1921b334ea4c3d9746a10053'
path = pathlib.Path(sys.argv[1]).resolve()
team, bundle, host = [os.environ[k] for k in ('APPLE_TEAM','BUNDLE','MATRIX_HOST')]
assert re.fullmatch('[A-Z0-9]{10}',team)
assert re.fullmatch(r'[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+',bundle)
assert re.fullmatch(r'[a-z0-9.-]+\.[a-z]+',host)
assert subprocess.check_output(['git','-C',path,'rev-parse','HEAD'],text=True).strip() == pin
app = path/'app.yml'
swift = path/'ElementX/Sources/Application/Settings/AppSettings.swift'
settings = app.read_text()
for key,value in dict(APP_DISPLAY_NAME='COVE',PRODUCTION_APP_NAME='COVE',APP_GROUP_IDENTIFIER='group.'+bundle,BASE_BUNDLE_IDENTIFIER=bundle,DEVELOPMENT_TEAM=team,CLASSIC_APP_GROUP_IDENTIFIER='group.'+bundle,CLASSIC_APP_KEYCHAIN_ACCESS_GROUP_IDENTIFIER='"$(DEVELOPMENT_TEAM).$(BASE_BUNDLE_IDENTIFIER)"').items():
    settings,count = re.subn(r'(?m)^  '+key+r': .*$', '  '+key+': '+value,settings)
    assert count == 1, key
source = swift.read_text()
for key,value in {
    'accountProviders': '[.managed(serverName: "'+host+'", baseURL: "https://'+host+'")]',
    'allowOtherAccountProviders':'false',
    'pushGatewayBaseURL':'"http://sygnal:5000"',
    'analyticsConfiguration':'nil',
    'bugReportSentryURL':'nil',
    'bugReportSentryRustURL':'nil',
    'bundledBugReportRageshakeConfiguration':'.disabled',
}.items():
    source,count = re.subn(r'(?m)^(    (?:private\(set\) )?(?:var|let) '+key+r'\b[^=\n]*= ).*$',lambda m:m[1]+value,source)
    assert count == 1, key
app.write_text(settings)
swift.write_text(source)
