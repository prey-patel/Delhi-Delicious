export function onRequestError(error:unknown,request:{method:string},context:{routeType:string}) {
  // URLs, bodies, stack traces and exception text may contain customer details.
  console.error(JSON.stringify({event:'dd.request_error',type:context.routeType,
    method:request.method,category:error instanceof TypeError?'type':'other'}))
}
