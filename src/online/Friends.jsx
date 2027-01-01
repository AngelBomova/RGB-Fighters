import { useCallback, useEffect, useRef, useState } from 'react';
import {GroupInvites} from './Events'
import { invitations } from './teamModes'
import api, { friendsSummary } from '../api';
import { createFriendsSocket } from '../socket';

const primary = 'rounded-xl bg-gray-900 px-4 py-2 text-sm text-white hover:bg-gray-700 disabled:opacity-50';
const secondary = 'rounded-xl bg-gray-100 px-4 py-2 text-sm text-gray-800 hover:bg-gray-200 disabled:opacity-50';
const accept = 'rounded-xl bg-green-700 px-4 py-2 text-sm text-white hover:bg-green-800 disabled:opacity-50';
const row = 'flex items-center justify-between gap-3 flex-wrap py-3';

// Only signed-in players on the home screen or friends page subscribe.
// Coalesce bursts of changes and refresh once when the next invitation expires.
function useFriends(token, load) {
  const [data,setData] = useState(null);
  const [error,setError] = useState('');
  const social=useRef(null)
  const [groups,setGroups]=useState([])
  const [revision,bump] = useState(0);
  const refresh = useCallback(() => bump(n => n+1), []);

  useEffect(() => {
    const socket = createFriendsSocket(token);
    social.current=socket
    // Subscribe before loading so an update cannot be missed during the first
    // request. Fall back to HTTP if the socket cannot connect promptly.
    let timer = setTimeout(() => { timer = null; refresh(); }, 800);
    const connected = () => { clearTimeout(timer); timer = null; refresh(); };
    const changed = () => {
      if (timer) return;
      timer = setTimeout(connected, 150);
    };
    // Keep invitations discoverable if the live connection drops.
    const fallback = setInterval(() => {
      if (!socket.connected && !document.hidden) refresh();
    }, 5000);
    socket.on('events:invites',setGroups);
    socket.on('connect', connected);
    socket.on('friends:changed', changed);
    return () => { clearInterval(fallback); clearTimeout(timer); socket.disconnect(); };
  }, [token,refresh]);

  useEffect(() => {
    if (!revision) return;
    let active = true, expiry;
    load(token).then(result => {
      if (!active) return;
      setData(result);
      setError('');
      const invites = [...(result.private1v1Requests || []), ...(result.teamRequests || []), ...(result.sentInvites || []), ...(result.acceptedInvites || [])];
      const seconds = Math.min(...invites.map(i => Number(i.seconds_left)), result.invites ? 60 : Infinity);
      if (Number.isFinite(seconds)) expiry = setTimeout(refresh, Math.max(1,seconds+1)*1000);
    }).catch(err => {
      if (active) setError(err.error || 'Could not load friends. Please refresh.');
    });
    return () => { active=false; clearTimeout(expiry); };
  }, [load,token,revision,refresh]);
  return {data,error,refresh,groups,decline:id=>social.current?.emit('events:decline',id)};
}

export function FriendsBadge({token}) {
  const {data,groups} = useFriends(token,friendsSummary);
  if (!groups.length && !data?.requests && !data?.invites) return null;
  return <span className="mt-2 inline-block rounded-full bg-blue-100 px-3 py-1 text-sm text-blue-800">
    {groups.length || data?.invites ? 'Game invite' : 'Friend request'}
  </span>;
}

export default function Friends({token,username,onJoin,onGroup,onExit,inviteType='private1v1'}) {
  const [type,setType]=useState(inviteType);
  const [cursors,setCursors] = useState({});
  const load = useCallback(auth => api.getFriends(auth,cursors), [cursors]);
  const {data,error,refresh,groups,decline} = useFriends(token,load);
  const [draft,setDraft] = useState('');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [removing,setRemoving] = useState(null);
  // Only follow the invitation just sent from this screen. Older accepted
  // invitations stay available via Join when returning to the friends list.
  const sentId = useRef(null);
  useEffect(() => {
    if (busy || !sentId.current) return;
    const accepted = data?.acceptedInvites.find(i => i.id === sentId.current);
    if (!accepted) return;
    sentId.current = null;
    onJoin(accepted);
  }, [busy,data,onJoin]);

  const full = data && data.friends.length >= data.limit;
  const openSlots = data
    ? Math.max(0, data.limit - data.friends.length - data.incoming.length - data.outgoing.length)
    : 0;

  async function update(action,success) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await action();
      if (success) success(result);
    } catch (err) {
      setMessage(err.error || 'Could not update friends. Please try again.');
    } finally {
      setBusy(false);
      refresh();
    }
  }

  function add(event) {
    event.preventDefault();
    if (!openSlots || !draft.trim()) return;
    update(() => api.sendFriendRequest(token,draft.trim()), result => {
      setDraft('');
      setMessage('Friend request sent to '+result.username+'.');
    });
  }

  function requestList(incoming) {
    const key = incoming ? 'incoming' : 'outgoing';
    const requests = data[key];
    const more = incoming ? data.moreIncoming : data.moreOutgoing;
    return <section>
      <h2 className="text-xl font-medium">{incoming ? 'Friend requests' : 'Sent requests'}</h2>
      {!requests.length && <p className="mt-2 text-sm text-gray-500">No pending requests.</p>}
      <ul className="divide-y divide-gray-100">
        {requests.map(request => {
          const respond = action => update(() => api.respondFriendRequest(token,request.id,action));
          return <li key={request.id} className={row}>
            <span>{request.username}</span>
            <div className="flex gap-2">
              {incoming && <button className={accept} disabled={full} onClick={() => respond('accept')}>Accept</button>}
              <button className={secondary} onClick={() => respond(incoming ? 'decline' : 'cancel')}>
                {incoming ? 'Decline' : 'Cancel'}
              </button>
            </div>
          </li>;
        })}
      </ul>
      <div className="flex gap-2">
        {cursors[key] && <button className={secondary} onClick={() => setCursors({...cursors,[key]:''})}>First page</button>}
        {more && <button className={secondary} onClick={() => setCursors({...cursors,[key]:requests.at(-1).id})}>Next page</button>}
      </div>
    </section>;
  }

  function friendRow(friend) {
    const sent = data.sentInvites.find(i =>  i.to_user_id===friend.id);
    const ready = data.acceptedInvites.find(i =>
      (i.to_user_id===friend.id || i.from_user_id===friend.id));
    const received = [...data.private1v1Requests,...(data.teamRequests || [])].some(i => i.from_user_id===friend.id);
    return <li key={friend.id} className={row}>
      <div>
        <div className="font-medium">{friend.username}</div>
        <div className="text-sm text-gray-500">{friend.wins}W - {friend.losses}L</div>
        {sent && <div role="status" className="text-sm text-blue-700">Waiting for {friend.username} to accept {invitations[sent.invite_type]}...</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {removing === friend.id ? <>
          <button className="rounded-xl bg-red-700 px-4 py-2 text-sm text-white"
            onClick={() => update(() => api.unfriend(token,friend.id), () => setRemoving(null))}>Confirm removal</button>
          <button className={secondary} onClick={() => setRemoving(null)}>Keep</button>
        </> : <>
          {ready ? <button className={accept} onClick={() => onJoin(ready)}>{ready.invite_type==='private1v1'?'Join 1v1':'Join '+invitations[ready.invite_type]}</button>
            : sent ? <button className={secondary} onClick={() => update(() => api.respondGameInvite(token,sent.id,'cancel'))}>Cancel invite</button>
            : received ? <span className="text-sm text-blue-700">Invited you</span>
            : <button className={primary} onClick={() => update(() => api.sendGameInvite(token,friend.id,type),
                result => { sentId.current = result.inviteId; })}>Invite to {type==='private1v1'?'1v1':'2v2'}</button>}
          <button className={secondary} onClick={() => setRemoving(friend.id)}>Remove</button>
        </>}
      </div>
    </li>;
  }

  return <section className="w-full max-w-5xl rounded-3xl bg-white p-6 text-left text-gray-900 shadow-xl sm:p-9">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-4xl font-light">Friends List</h1>
        <p className="mt-1 text-sm text-gray-500">Signed in as {username}</p>
      </div>
      <div className="flex gap-2">
        <button className={secondary} onClick={refresh}>Refresh</button>
        <button className={primary} disabled={busy} onClick={onExit}>Return Home</button>
      </div>
    </header>
    <div className="mt-5 flex flex-wrap gap-3">
      <button className={secondary} disabled={!data} onClick={()=>onGroup({kind:'squad',friends:data.friends})}>Private 2v2</button>
      <button className={secondary} disabled={!data} onClick={()=>onGroup({kind:'friends',friends:data.friends})}>Friends Tournament</button>
      <button className={secondary} disabled={!data} onClick={()=>onGroup({kind:'duo',friends:data.friends})}>2v2 Tournament</button>
      <GroupInvites decline={decline} items={groups} onOpen={onGroup}/>
    </div>
    <fieldset className="mt-6 min-w-0" disabled={busy}>
      <form className="flex flex-wrap gap-2" onSubmit={add}>
        <input aria-label="Friend username" className="min-w-0 flex-1 rounded-xl border border-gray-300 px-4 py-2"
          autoComplete="off" placeholder="Enter a username" maxLength={12}
          value={draft} onChange={event => setDraft(event.target.value)} />
        <button className={primary} disabled={!openSlots || !draft.trim()}>Add Friend</button>
      </form>
      {data && <p className="mt-2 text-sm text-gray-600">
        {openSlots} {openSlots === 1 ? 'slot' : 'slots'} available. Sent and received requests each reserve one spot.
      </p>}
      <div role="status" className="mt-2 text-sm text-gray-600">
        {error || message || (full ? 'Your list is full. Remove a friend to make room.' : !data && 'Loading friends...')}
      </div>
      {data && <>
        {[...data.private1v1Requests,...(data.teamRequests || [])].map(invite =>
          <div key={invite.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-blue-50 p-4">
            <span><strong>{invite.username}</strong> invited you to {invitations[invite.invite_type]}.</span>
            <div className="flex gap-2">
              <button className={accept} onClick={() => update(() => api.respondGameInvite(token,invite.id,'accept'), () => onJoin(invite))}>Accept &amp; join</button>
              <button className={secondary} onClick={() => update(() => api.respondGameInvite(token,invite.id,'decline'))}>Decline</button>
            </div>
          </div>)}
        <div className="mt-6 grid gap-8 lg:grid-cols-5">
          <section className="lg:col-span-3">
            <h2 className="flex items-center justify-between text-xl font-medium">Friends
              <span className="rounded-full bg-gray-100 px-3 py-1 text-sm">{data.friends.length} / {data.limit}</span>
            </h2>
            <label className="block my-3 text-sm font-semibold">Invite to
              <select className="ml-2 rounded-xl border border-gray-200 px-3 py-2" value={type} onChange={e=>setType(e.target.value)}>
                {Object.entries(invitations).map(([key,name])=><option key={key} value={key}>{key==='private1v1'?name:'2v2 '+name}</option>)}
              </select>
            </label>
            <p className="my-3 text-sm text-gray-600">Only public matches affect your record. Invites expire in one minute. After acceptance, both players have one minute to join.</p>
            {!data.friends.length && <p className="rounded-xl bg-gray-50 p-5 text-sm text-gray-600">Add a friend by username to play a private match.</p>}
            <ul className="divide-y divide-gray-100">{data.friends.map(friendRow)}</ul>
          </section>
          <div className="space-y-6 lg:col-span-2 lg:border-l lg:border-gray-100 lg:pl-6">
            {requestList(true)}
            {requestList(false)}
          </div>
        </div>
      </>}
    </fieldset>
  </section>;
}
