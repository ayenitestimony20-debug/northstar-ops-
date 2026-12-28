const API_BASE = import.meta.env.VITE_API_BASE ?? '/api';
export interface Product { id:string; sku:string; name:string; unit:string; reorderPoint:string; active:boolean; }
export interface Warehouse { id:string; code:string; name:string; isTransit:boolean; active:boolean; }
export interface Balance { productId:string; sku:string; productName:string; unit:string; warehouseId:string; warehouseCode:string; warehouseName:string; onHand:string; reserved:string; available:string; reorderPoint:string; }
export interface Session { accessToken:string; tokenType:string; expiresIn:string; user:{id:string;email:string}; workspace:{id:string}; role:string; }

export class ApiError extends Error { constructor(public status:number, message:string){super(message);} }
export async function api<T>(path:string, options:RequestInit = {}):Promise<T> {
  const token = sessionStorage.getItem('northstar.access');
  const headers = new Headers(options.headers);
  if(options.body && !headers.has('Content-Type')) headers.set('Content-Type','application/json');
  if(token) headers.set('Authorization',`Bearer ${token}`);
  const response=await fetch(`${API_BASE}${path}`,{...options,headers});
  const payload=await response.json().catch(()=>null) as any;
  if(!response.ok) throw new ApiError(response.status,payload?.message ?? `Request failed (${response.status})`);
  return payload as T;
}
