// Shows the photo (imageUrl from your API) when there is one, otherwise the emoji.
export default function Pic({ item, small }) {
  return item.imageUrl
    ? <img className={small ? 'pic sm' : 'pic'} src={item.imageUrl} alt="" loading="lazy" />
    : <span className="em">{item.e}</span>;
}
