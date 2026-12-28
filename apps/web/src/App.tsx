import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowLeftRight, Bookmark, Boxes, ClipboardList, LayoutDashboard, LogOut, PackagePlus, Plus, RefreshCw, Search, ShieldCheck, Warehouse as WarehouseIcon } from 'lucide-react';
import { api, type Balance, type Product, type Session, type Warehouse } from './api';

type Tab='overview'|'products'|'inventory'|'reservations'|'movements'|'transfers';
function Login({onLogin}:{onLogin:(session:Session)=>void}) {
  const [mode,setMode]=useState<'login'|'register'>('login');
  const [workspaceName,setWorkspaceName]=useState('');
  const [workspaceSlug,setWorkspaceSlug]=useState('northstar-demo');
  const [fullName,setFullName]=useState('');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [error,setError]=useState('');
  const acceptSession=(session:Session)=>{
    sessionStorage.setItem('northstar.access',session.accessToken);
    onLogin(session);
  };
  const login=useMutation({
    mutationFn:()=>api<Session>('/auth/login',{method:'POST',body:JSON.stringify({workspaceSlug,email,password})}),
    onSuccess:acceptSession,
    onError:e=>setError(e instanceof Error?e.message:'Unable to sign in.')
  });
  const register=useMutation({
    mutationFn:()=>api<Session>('/auth/register',{method:'POST',body:JSON.stringify({workspaceName,workspaceSlug,fullName,email,password})}),
    onSuccess:acceptSession,
    onError:e=>setError(e instanceof Error?e.message:'Workspace could not be created.')
  });
  const submit=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    setError('');
    if(mode==='login') login.mutate();
    else register.mutate();
  };
  const pending=login.isPending||register.isPending;
  return <main className="login-shell"><div className="login-card">
    <div className="brand-mark">N</div><p className="eyebrow">WAREHOUSE OPERATIONS</p>
    <h1>{mode==='login'?'Welcome to Northstar':'Create your workspace'}</h1>
    <p className="muted">{mode==='login'?'Sign in to manage stock, inventory and transfers.':'Set up a private workspace and its first owner account.'}</p>
    <form onSubmit={submit} className="stack-form">
      {mode==='register'&&<>
        <label>Workspace name<input required minLength={2} maxLength={120} value={workspaceName} onChange={e=>setWorkspaceName(e.target.value)} placeholder="e.g. Northstar Distribution"/></label>
        <label>Workspace slug<input required pattern="[a-z0-9][a-z0-9-]{1,48}[a-z0-9]" minLength={3} maxLength={50} value={workspaceSlug} onChange={e=>setWorkspaceSlug(e.target.value)} placeholder="northstar-distribution"/></label>
        <label>Your full name<input required minLength={2} maxLength={120} value={fullName} onChange={e=>setFullName(e.target.value)} autoComplete="name"/></label>
      </>}
      {mode==='login'&&<label>Workspace slug<input required value={workspaceSlug} onChange={e=>setWorkspaceSlug(e.target.value)} autoComplete="organization"/></label>}
      <label>Email address<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="username"/></label>
      <label>Password<input required type="password" minLength={mode==='register'?14:1} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='login'?'current-password':'new-password'}/>{mode==='register'&&<small className="field-hint">Use at least 14 characters.</small>}</label>
      {error&&<div className="error" role="alert">{error}</div>}
      <button className="primary" disabled={pending}>{pending?(mode==='login'?'Signing in…':'Creating workspace…'):(mode==='login'?'Sign in':'Create workspace')}</button>
    </form>
    <p className="auth-switch">{mode==='login'?'New to Northstar?':'Already have a workspace?'} <button type="button" disabled={pending} onClick={()=>{setError('');setMode(mode==='login'?'register':'login');}}>{mode==='login'?'Create an account':'Sign in'}</button></p>
  </div></main>;
}

export default function App(){
  const [session,setSession]=useState<Session|null>(()=>{const saved=sessionStorage.getItem('northstar.session');if(!saved)return null;try{return JSON.parse(saved) as Session;}catch{return null;}}); const [tab,setTab]=useState<Tab>('overview'); const [search,setSearch]=useState(''); const queryClient=useQueryClient();
  const products=useQuery({queryKey:['products'],queryFn:()=>api<Product[]>('/products'),enabled:!!session});
  const filteredProducts=useMemo(()=>{const term=search.trim().toLocaleLowerCase();return (products.data??[]).filter(p=>!term||p.sku.toLocaleLowerCase().includes(term)||p.name.toLocaleLowerCase().includes(term));},[products.data,search]);
  const warehouses=useQuery({queryKey:['warehouses'],queryFn:()=>api<Warehouse[]>('/warehouses'),enabled:!!session});
  const balances=useQuery({queryKey:['balances'],queryFn:()=>api<Balance[]>('/inventory/balances'),enabled:!!session});
  const [productForm,setProductForm]=useState({sku:'',name:'',unit:'each',reorderPoint:'0'}); const [adjustForm,setAdjustForm]=useState({productId:'',warehouseId:'',delta:'',movementType:'RECEIPT',reason:''}); const [message,setMessage]=useState(''); const adjustmentRequest=useRef<{body:string;key:string}|null>(null);
  const createProduct=useMutation({mutationFn:()=>api('/products',{method:'POST',body:JSON.stringify({...productForm,reorderPoint:Number(productForm.reorderPoint)})}),onSuccess:()=>{setProductForm({sku:'',name:'',unit:'each',reorderPoint:'0'});setMessage('Product created.');queryClient.invalidateQueries({queryKey:['products']});},onError:e=>setMessage(e instanceof Error?e.message:'Product could not be created.')});
  const adjust=useMutation({mutationFn:()=>{const body=JSON.stringify({...adjustForm,delta:Number(adjustForm.delta)});const key=adjustmentRequest.current?.body===body?adjustmentRequest.current.key:crypto.randomUUID();adjustmentRequest.current={body,key};return api('/inventory/adjustments',{method:'POST',headers:{'Idempotency-Key':key},body});},onSuccess:()=>{adjustmentRequest.current=null;setMessage('Stock adjustment recorded.');setAdjustForm({...adjustForm,delta:'',reason:''});queryClient.invalidateQueries({queryKey:['balances']});},onError:e=>setMessage(e instanceof Error?e.message:'Stock adjustment failed.')});
  const summary=useMemo(()=>{const rows=balances.data??[];return {skus:products.data?.length??0,locations:warehouses.data?.filter(w=>!w.isTransit).length??0,units:rows.reduce((n,b)=>n+Number(b.onHand),0),low:rows.filter(b=>b.warehouseCode!=='TRANSIT'&&Number(b.available)<=Number(b.reorderPoint)).length};},[balances.data,products.data,warehouses.data]);
  if(!session)return <Login onLogin={(value)=>{sessionStorage.setItem('northstar.access',value.accessToken);sessionStorage.setItem('northstar.session',JSON.stringify(value));setSession(value);}}/>;
  const nav:[Tab,string,any][]=[['overview','Overview',LayoutDashboard],['products','Products',Boxes],['inventory','Inventory',ClipboardList],['reservations','Reservations',Bookmark],['movements','Movements',Activity],['transfers','Transfers',ArrowLeftRight]];
  const logout=()=>{sessionStorage.removeItem('northstar.access');sessionStorage.removeItem('northstar.session');setSession(null);queryClient.clear();};
  return <div className="app-shell"><aside className="sidebar"><div className="brand"><div className="brand-mark small">N</div><div><b>Northstar</b><span>OPS PLATFORM</span></div></div><div className="workspace-pill"><span className="status-dot"/> {session.workspace.id.slice(0,8)} · {session.role}</div><nav>{nav.map(([key,label,Icon])=><button key={key} className={tab===key?'nav-item active':'nav-item'} onClick={()=>setTab(key)}><Icon size={18}/>{label}</button>)}</nav><div className="sidebar-bottom"><div className="secure-note"><ShieldCheck size={16}/><span>Workspace-scoped access</span></div><button onClick={logout} className="nav-item"><LogOut size={18}/>Sign out</button></div></aside>
  <main className="main"><header className="topbar"><div><p className="eyebrow">NORTHSTAR OPERATIONS</p><h1>{nav.find(n=>n[0]===tab)?.[1]}</h1></div><div className="top-actions"><span className="user-badge">{session.user.email}</span><button className="icon-button" aria-label="Refresh data" onClick={()=>queryClient.invalidateQueries()}><RefreshCw size={17}/></button></div></header>
  {message&&<div className="notice" role="status">{message}<button onClick={()=>setMessage('')} aria-label="Dismiss">×</button></div>}
  {tab==='overview'&&<><section className="welcome-panel"><div><p className="eyebrow light">INVENTORY CONTROL CENTRE</p><h2>Good operations start with accurate stock.</h2><p>Monitor availability, keep movements traceable, and act before inventory runs short.</p></div><div className="welcome-icon"><WarehouseIcon size={56}/></div></section><section className="stat-grid"><Stat title="Active products" value={summary.skus.toLocaleString()} icon={<Boxes/>}/><Stat title="Physical locations" value={summary.locations.toLocaleString()} icon={<WarehouseIcon/>}/><Stat title="Units on hand" value={summary.units.toLocaleString(undefined,{maximumFractionDigits:2})} icon={<PackagePlus/>}/><Stat title="Low stock lines" value={summary.low.toLocaleString()} icon={<Activity/>} warning={summary.low>0}/></section><section className="content-grid"><div className="panel"><div className="panel-head"><div><h3>Stock watchlist</h3><p>Items at or below their reorder point</p></div><button className="text-button" onClick={()=>setTab('inventory')}>View inventory →</button></div><InventoryTable rows={(balances.data??[]).filter(b=>b.warehouseCode!=='TRANSIT'&&Number(b.available)<=Number(b.reorderPoint)).slice(0,6)} empty="No low-stock lines right now."/></div><div className="panel"><div className="panel-head"><div><h3>Quick actions</h3><p>Common warehouse tasks</p></div></div><button className="quick-action" onClick={()=>setTab('products')}><span className="quick-icon"><Boxes/></span><span><b>Add product</b><small>Create a new SKU</small></span><Plus size={16}/></button><button className="quick-action" onClick={()=>setTab('inventory')}><span className="quick-icon"><PackagePlus/></span><span><b>Adjust stock</b><small>Receive, issue or correct stock</small></span><Plus size={16}/></button><button className="quick-action" onClick={()=>setTab('transfers')}><span className="quick-icon"><ArrowLeftRight/></span><span><b>Move stock</b><small>Transfer between locations</small></span><Plus size={16}/></button></div></section></>}
  {tab==='products'&&<section className="panel"><div className="panel-head"><div><h3>Product catalogue</h3><p>Maintain SKU identity and reorder thresholds.</p></div><div className="search-box"><Search size={16}/><input placeholder="Search SKU or product" value={search} onChange={e=>setSearch(e.target.value)}/></div></div><form className="inline-form" onSubmit={e=>{e.preventDefault();createProduct.mutate();}}><input placeholder="SKU" value={productForm.sku} onChange={e=>setProductForm({...productForm,sku:e.target.value})} required/><input placeholder="Product name" value={productForm.name} onChange={e=>setProductForm({...productForm,name:e.target.value})} required/><select value={productForm.unit} onChange={e=>setProductForm({...productForm,unit:e.target.value})}><option value="each">Each</option><option value="box">Box</option><option value="kg">Kg</option><option value="l">Litre</option><option value="pack">Pack</option></select><input type="number" min="0" step="0.0001" placeholder="Reorder point" value={productForm.reorderPoint} onChange={e=>setProductForm({...productForm,reorderPoint:e.target.value})}/><button className="primary" disabled={createProduct.isPending}>Add product</button></form><div className="table-wrap"><table><thead><tr><th>SKU</th><th>Product</th><th>Unit</th><th>Reorder point</th><th>Status</th></tr></thead><tbody>{filteredProducts.map(p=><tr key={p.id}><td className="mono">{p.sku}</td><td><b>{p.name}</b></td><td>{p.unit}</td><td>{p.reorderPoint}</td><td><span className="pill green">Active</span></td></tr>)}</tbody></table></div></section>}
  {tab==='inventory'&&<><section className="panel"><div className="panel-head"><div><h3>Stock balances</h3><p>On-hand, reserved and available quantity by location.</p></div><button className="icon-button" onClick={()=>queryClient.invalidateQueries({queryKey:['balances']})}><RefreshCw size={16}/></button></div><InventoryTable rows={balances.data??[]} empty="No stock balances yet."/></section><section className="panel form-panel"><div className="panel-head"><div><h3>Record stock movement</h3><p>Every adjustment creates an immutable ledger entry.</p></div></div><form className="inline-form" onSubmit={e=>{e.preventDefault();adjust.mutate();}}><select required value={adjustForm.productId} onChange={e=>setAdjustForm({...adjustForm,productId:e.target.value})}><option value="">Select product</option>{(products.data??[]).map(p=><option value={p.id} key={p.id}>{p.sku} — {p.name}</option>)}</select><select required value={adjustForm.warehouseId} onChange={e=>setAdjustForm({...adjustForm,warehouseId:e.target.value})}><option value="">Select warehouse</option>{(warehouses.data??[]).filter(w=>!w.isTransit).map(w=><option value={w.id} key={w.id}>{w.code} — {w.name}</option>)}</select><select value={adjustForm.movementType} onChange={e=>setAdjustForm({...adjustForm,movementType:e.target.value})}><option value="RECEIPT">Receipt (+)</option><option value="ISSUE">Issue (−)</option>{['OWNER','ADMIN','MANAGER'].includes(session.role)&&<option value="ADJUSTMENT">Count correction</option>}</select><input required type="number" step="0.0001" placeholder="Quantity (+/-)" value={adjustForm.delta} onChange={e=>setAdjustForm({...adjustForm,delta:e.target.value})}/><input required minLength={3} placeholder="Reason" value={adjustForm.reason} onChange={e=>setAdjustForm({...adjustForm,reason:e.target.value})}/><button className="primary" disabled={adjust.isPending}>Record movement</button></form><p className="tiny">Issue quantities must be negative; receipts must be positive. Count corrections require a management role.</p></section></>}
  {tab==='reservations'&&<section className="panel"><div className="panel-head"><div><h3>Stock reservations</h3><p>Reserve available stock for an order or job, then release it or consume it when fulfilled.</p></div></div><ReservationForm products={products.data??[]} warehouses={(warehouses.data??[]).filter(w=>!w.isTransit)} onDone={()=>{queryClient.invalidateQueries({queryKey:['balances']});}} onMessage={setMessage}/></section>}
  {tab==='movements'&&<section className="panel"><div className="panel-head"><div><h3>Movement ledger</h3><p>Choose a product and warehouse to inspect its append-only history.</p></div></div><MovementViewer products={products.data??[]} warehouses={warehouses.data??[]}/></section>}
  {tab==='transfers'&&<section className="panel"><div className="panel-head"><div><h3>Warehouse transfers</h3><p>Stock dispatches move into the transit location; receiving moves it to the destination. The total remains accounted for in transit.</p></div></div><TransferForm products={products.data??[]} warehouses={(warehouses.data??[]).filter(w=>!w.isTransit)} onDone={()=>queryClient.invalidateQueries({queryKey:['balances']})} onMessage={setMessage}/></section>}
  <footer>Northstar Ops <span>•</span> Inventory ledger-backed workflow <span>•</span> {session.role}</footer></main></div>;
}
function Stat({title,value,icon,warning=false}:{title:string;value:string;icon:ReactNode;warning?:boolean}){return <div className="stat-card"><div className={warning?'stat-icon warning':'stat-icon'}>{icon}</div><div><span>{title}</span><strong>{value}</strong></div></div>}
function InventoryTable({rows,empty}:{rows:Balance[];empty:string}){return <div className="table-wrap"><table><thead><tr><th>SKU / Product</th><th>Warehouse</th><th>On hand</th><th>Reserved</th><th>Available</th></tr></thead><tbody>{rows.map((b,i)=><tr key={`${b.productId}-${b.warehouseId}-${i}`}><td><b>{b.productName}</b><small className="cell-sub">{b.sku}</small></td><td>{b.warehouseCode}</td><td>{b.onHand}</td><td>{b.reserved}</td><td><span className={Number(b.available)<=Number(b.reorderPoint)?'pill amber':'pill green'}>{b.available}</span></td></tr>)}{rows.length===0&&<tr><td colSpan={5} className="empty">{empty}</td></tr>}</tbody></table></div>}
function MovementViewer({products,warehouses}:{products:Product[];warehouses:Warehouse[]}){const [productId,setProductId]=useState('');const [warehouseId,setWarehouseId]=useState('');const q=useQuery({queryKey:['movements',productId,warehouseId],queryFn:()=>api<any[]>(`/inventory/products/${productId}/warehouses/${warehouseId}/movements`),enabled:!!productId&&!!warehouseId});return <><div className="inline-form"><select value={productId} onChange={e=>setProductId(e.target.value)}><option value="">Product</option>{products.map(p=><option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}</select><select value={warehouseId} onChange={e=>setWarehouseId(e.target.value)}><option value="">Warehouse</option>{warehouses.map(w=><option key={w.id} value={w.id}>{w.code}</option>)}</select></div><div className="table-wrap"><table><thead><tr><th>Type</th><th>On-hand Δ</th><th>Reserved Δ</th><th>Balance after</th><th>Reason</th><th>Date</th></tr></thead><tbody>{(q.data??[]).map((m:any)=><tr key={m.id}><td><span className="pill blue">{m.movementType}</span></td><td>{m.onHandDelta}</td><td>{m.reservedDelta}</td><td>{m.onHandAfter} / {m.reservedAfter}</td><td>{m.reason??m.referenceType??'—'}</td><td>{new Date(m.createdAt).toLocaleString()}</td></tr>)}{q.isLoading&&<tr><td colSpan={6} className="empty">Loading movement history…</td></tr>}{q.isError&&<tr><td colSpan={6} className="empty">Movement history could not be loaded.</td></tr>}{!q.isLoading&&!q.isError&&!q.data?.length&&<tr><td colSpan={6} className="empty">Choose a product and warehouse to view movements.</td></tr>}</tbody></table></div></>}
type TransferSummary={id:string;transferNumber:string;status:string;fromWarehouseCode:string;toWarehouseCode:string;transitWarehouseCode:string;createdAt:string;dispatchedAt:string|null;receivedAt:string|null;lines:Array<{productId:string;sku:string;productName:string;quantity:string}>};
function TransferForm({products,warehouses,onDone,onMessage}:{products:Product[];warehouses:Warehouse[];onDone:()=>void;onMessage:(m:string)=>void}){
  const queryClient=useQueryClient();
  const [from,setFrom]=useState('');
  const [to,setTo]=useState('');
  const [product,setProduct]=useState('');
  const [quantity,setQuantity]=useState('');
  const dispatchRequest=useRef<{body:string;key:string}|null>(null);
  const transfers=useQuery({queryKey:['transfers'],queryFn:()=>api<TransferSummary[]>('/inventory/transfers')});
  const create=useMutation({
    mutationFn:()=>{
      const body=JSON.stringify({fromWarehouseId:from,toWarehouseId:to,lines:[{productId:product,quantity:Number(quantity)}]});
      const key=dispatchRequest.current?.body===body?dispatchRequest.current.key:crypto.randomUUID();
      dispatchRequest.current={body,key};
      return api<{transferNumber:string}>('/inventory/transfers',{method:'POST',headers:{'Idempotency-Key':key},body});
    },
    onSuccess:r=>{
      dispatchRequest.current=null;
      onMessage(`Transfer ${r.transferNumber} dispatched into the in-transit location.`);
      setQuantity('');
      onDone();
      queryClient.invalidateQueries({queryKey:['transfers']});
    },
    onError:e=>onMessage(e instanceof Error?e.message:'Transfer failed.')
  });
  const receive=useMutation({
    mutationFn:(id:string)=>api<{status:string}>(`/inventory/transfers/${id}/receive`,{method:'POST'}),
    onSuccess:()=>{
      onMessage('Transfer received. Transit stock has moved into the destination warehouse.');
      onDone();
      queryClient.invalidateQueries({queryKey:['transfers']});
    },
    onError:e=>onMessage(e instanceof Error?e.message:'Transfer receipt failed.')
  });
  return <>
    <form className="inline-form" onSubmit={e=>{e.preventDefault();if(from===to){onMessage('Source and destination must differ.');return;}create.mutate();}}>
      <select required value={from} onChange={e=>setFrom(e.target.value)}><option value="">From warehouse</option>{warehouses.map(w=><option value={w.id} key={w.id}>{w.code} — {w.name}</option>)}</select>
      <select required value={to} onChange={e=>setTo(e.target.value)}><option value="">To warehouse</option>{warehouses.map(w=><option value={w.id} key={w.id}>{w.code} — {w.name}</option>)}</select>
      <select required value={product} onChange={e=>setProduct(e.target.value)}><option value="">Product</option>{products.map(p=><option value={p.id} key={p.id}>{p.sku} — {p.name}</option>)}</select>
      <input required type="number" step="0.0001" min="0.0001" placeholder="Quantity" value={quantity} onChange={e=>setQuantity(e.target.value)}/>
      <button className="primary" disabled={create.isPending}>Dispatch transfer</button>
    </form>
    <p className="tiny">Dispatch moves stock into the transit warehouse. Use the receipt action below when the goods arrive.</p>
    <div className="panel-head transfer-history-head"><div><h3>Recent transfers</h3><p>Track stock while it is travelling between warehouses.</p></div><button className="icon-button" onClick={()=>queryClient.invalidateQueries({queryKey:['transfers']})}><RefreshCw size={16}/></button></div>
    <div className="table-wrap"><table><thead><tr><th>Transfer</th><th>Route</th><th>Items</th><th>Status</th><th>Dispatched</th><th>Action</th></tr></thead><tbody>
      {(transfers.data??[]).map(t=><tr key={t.id}><td className="mono">{t.transferNumber}</td><td>{t.fromWarehouseCode} → {t.toWarehouseCode}</td><td>{t.lines.map(l=>`${l.sku} × ${l.quantity}`).join(', ')}</td><td><span className={t.status==='RECEIVED'?'pill green':t.status==='IN_TRANSIT'?'pill amber':'pill blue'}>{t.status.replaceAll('_',' ')}</span></td><td>{t.dispatchedAt?new Date(t.dispatchedAt).toLocaleString():'—'}</td><td>{t.status==='IN_TRANSIT'?<button className="small-button" disabled={receive.isPending} onClick={()=>receive.mutate(t.id)}>Receive stock</button>:t.receivedAt?new Date(t.receivedAt).toLocaleString():'—'}</td></tr>)}
      {transfers.isLoading&&<tr><td colSpan={6} className="empty">Loading recent transfers…</td></tr>}
      {transfers.isError&&<tr><td colSpan={6} className="empty">Transfers could not be loaded. Refresh to retry.</td></tr>}
      {!transfers.isLoading&&!transfers.isError&&!(transfers.data??[]).length&&<tr><td colSpan={6} className="empty">No transfers have been created in this workspace.</td></tr>}
    </tbody></table></div>
  </>;
}

type ReservationSummary={id:string;reference:string;status:'ACTIVE'|'RELEASED'|'CONSUMED';createdAt:string;lines:Array<{productId:string;sku:string;productName:string;warehouseId:string;warehouseCode:string;quantity:string}>};
function ReservationForm({products,warehouses,onDone,onMessage}:{products:Product[];warehouses:Warehouse[];onDone:()=>void;onMessage:(m:string)=>void}){
  const queryClient=useQueryClient();
  const [reference,setReference]=useState('');
  const [product,setProduct]=useState('');
  const [warehouse,setWarehouse]=useState('');
  const [quantity,setQuantity]=useState('');
  const reserveRequest=useRef<{body:string;key:string}|null>(null);
  const reservations=useQuery({queryKey:['reservations'],queryFn:()=>api<ReservationSummary[]>('/inventory/reservations')});
  const create=useMutation({
    mutationFn:()=>{
      const body=JSON.stringify({reference:reference.trim(),lines:[{productId:product,warehouseId:warehouse,quantity:Number(quantity)}]});
      const key=reserveRequest.current?.body===body?reserveRequest.current.key:crypto.randomUUID();
      reserveRequest.current={body,key};
      return api<{reservationId:string}>('/inventory/reservations',{method:'POST',headers:{'Idempotency-Key':key},body});
    },
    onSuccess:()=>{
      reserveRequest.current=null;
      onMessage('Stock reserved. Available quantity has been reduced without changing on-hand stock.');
      setReference('');setQuantity('');
      onDone();queryClient.invalidateQueries({queryKey:['reservations']});
    },
    onError:e=>onMessage(e instanceof Error?e.message:'Reservation could not be created.')
  });
  const action=useMutation({
    mutationFn:({id,kind}:{id:string;kind:'release'|'consume'})=>api(`/inventory/reservations/${id}/${kind}`,{method:'POST'}),
    onSuccess:(_,variables)=>{
      onMessage(variables.kind==='consume'?'Reservation consumed. On-hand stock has been reduced.':'Reservation released. Stock is available again.');
      onDone();queryClient.invalidateQueries({queryKey:['reservations']});
    },
    onError:e=>onMessage(e instanceof Error?e.message:'Reservation action failed.')
  });
  return <>
    <form className="inline-form" onSubmit={e=>{e.preventDefault();create.mutate();}}>
      <input required minLength={2} maxLength={120} placeholder="Order or job reference" value={reference} onChange={e=>setReference(e.target.value)}/>
      <select required value={product} onChange={e=>setProduct(e.target.value)}><option value="">Product</option>{products.map(p=><option value={p.id} key={p.id}>{p.sku} — {p.name}</option>)}</select>
      <select required value={warehouse} onChange={e=>setWarehouse(e.target.value)}><option value="">Warehouse</option>{warehouses.map(w=><option value={w.id} key={w.id}>{w.code} — {w.name}</option>)}</select>
      <input required type="number" min="0.0001" step="0.0001" placeholder="Quantity" value={quantity} onChange={e=>setQuantity(e.target.value)}/>
      <button className="primary" disabled={create.isPending}>Reserve stock</button>
    </form>
    <p className="tiny">Reservations reduce available stock but leave on-hand quantity unchanged. Consumption reduces on-hand; release makes the quantity available again.</p>
    <div className="panel-head transfer-history-head"><div><h3>Recent reservations</h3><p>Review and complete or release active holds.</p></div><button className="icon-button" onClick={()=>queryClient.invalidateQueries({queryKey:['reservations']})}><RefreshCw size={16}/></button></div>
    <div className="table-wrap"><table><thead><tr><th>Reference</th><th>Items</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>
      {(reservations.data??[]).map(r=><tr key={r.id}><td className="mono">{r.reference}</td><td>{r.lines.map(l=>`${l.sku} × ${l.quantity} @ ${l.warehouseCode}`).join(', ')}</td><td><span className={r.status==='ACTIVE'?'pill blue':r.status==='CONSUMED'?'pill green':'pill'}>{r.status}</span></td><td>{new Date(r.createdAt).toLocaleString()}</td><td>{r.status==='ACTIVE'?<div className="action-pair"><button className="small-button" disabled={action.isPending} onClick={()=>action.mutate({id:r.id,kind:'consume'})}>Consume</button><button className="small-button secondary" disabled={action.isPending} onClick={()=>action.mutate({id:r.id,kind:'release'})}>Release</button></div>:'—'}</td></tr>)}
      {reservations.isLoading&&<tr><td colSpan={5} className="empty">Loading reservation history…</td></tr>}
      {reservations.isError&&<tr><td colSpan={5} className="empty">Reservations could not be loaded. Refresh to retry.</td></tr>}
      {!reservations.isLoading&&!reservations.isError&&!(reservations.data??[]).length&&<tr><td colSpan={5} className="empty">No reservations have been created in this workspace.</td></tr>}
    </tbody></table></div>
  </>;
}
