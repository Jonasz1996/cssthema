"""Demo-inhoud voor de Zabbix-testopstelling: agent bereikbaar, 3 hosts met tags, een probleem per ernst."""
import json, urllib.request
import os; URL=os.environ.get('BASE','http://localhost:8089/')+'api_jsonrpc.php'
def call(m, p, tok=None):
    h={'Content-Type':'application/json-rpc'}
    if tok: h['Authorization']='Bearer '+tok
    r=json.load(urllib.request.urlopen(urllib.request.Request(URL, json.dumps({'jsonrpc':'2.0','method':m,'params':p,'id':1}).encode(), h)))
    if 'error' in r: print(m, r['error'])
    return r.get('result')
t=call('user.login',{'username':'Admin','password':'zabbix'})
# agent bereikbaar maken
iface=call('hostinterface.get',{'hostids':'10084'},t)[0]
call('hostinterface.update',{'interfaceid':iface['interfaceid'],'useip':0,'dns':'zabbix-agent'},t)
g=call('hostgroup.get',{'filter':{'name':['Linux servers']}},t)[0]['groupid']
names=['web01.lab','db01.lab','nas.lab']
for i,n in enumerate(names):
    h=call('host.create',{'host':n,'groups':[{'groupid':g}],'tags':[{'tag':'omgeving','value':'lab'},{'tag':'rol','value':['web','db','opslag'][i]}]},t)
    hid=h['hostids'][0]
    it=call('item.create',{'hostid':hid,'name':'Uptime server','key_':'zabbix[uptime]','type':5,'value_type':3,'delay':'30s'},t)
for sev,(n,desc) in enumerate([('nas.lab','Not classified test'),('nas.lab','Schijf /data bijna vol'),('web01.lab','Certificaat verloopt binnen 14 dagen'),('db01.lab','Trage queries in PostgreSQL'),('web01.lab','HTTP 502 op nextcloud'),('db01.lab','PostgreSQL is down')]):
    call('trigger.create',{'description':desc,'expression':f'last(/{n}/zabbix[uptime])>0','priority':sev,'tags':[{'tag':'scope','value':['availability','capacity','security','performance','availability','availability'][sev]},{'tag':'component','value':'test'}]},t)
print('ok')
